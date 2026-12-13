import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { skipWhatsNew } from "./whats-new-seen.js";
import { SIZES, UA, useHangry } from "./harness.js";
import { testEmail } from "../http.js";

// Fake people and messages only. Screenshots go to test/ui/screenshots (gitignored).
const SHOT_DIR = path.resolve("test/ui/screenshots/chat-mute-title");
const hangry = useHangry({ tz: "UTC" });
const call = hangry.call;
const LONG_TITLE = "Sunset picnic with the whole climbing crew at the lake";

async function shot(page: Page, name: string, width: number, height: number) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}-${width}x${height}.png`) });
}

async function seed() {
  const alex = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Alex" });
  const circle = (await call("POST", "/api/circles", alex.token, { name: "Friends" })).circle;
  const bea = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Bea", code: circle.inviteCode });
  hangry.confirmEmails();
  await call("POST", "/api/circles/chat", alex.token, { text: "Hello circle" });
  const social = (await call("POST", "/api/socials", alex.token, { note: LONG_TITLE })).social;
  await call("POST", `/api/socials/${social.id}/reply`, bea.token, { reply: "in" });
  await call("POST", `/api/socials/${social.id}/chat`, alex.token, { text: "See you there" });
  return { alex, bea };
}

async function openAs(token: string, width: number, height: number): Promise<Page> {
  const context = await hangry.browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, userAgent: UA });
  await skipWhatsNew(context);
  await context.addInitScript((value) => {
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_install_later", String(Date.now()));
  }, token);
  const page = await context.newPage();
  await page.goto(hangry.baseUrl);
  await page.locator(".tabbar").waitFor();
  return page;
}

type Box = { left: number; right: number; top: number; bottom: number; height: number };
const box = async (page: Page, selector: string): Promise<Box> => {
  const b = (await page.locator(selector).first().boundingBox())!;
  return { left: b.x, right: b.x + b.width, top: b.y, bottom: b.y + b.height, height: b.height };
};

/** Tapping the bell mutes (Unmute chat, pressed), tapping again unmutes, and the button keeps a 44px target. */
async function toggleMute(page: Page, tag: string) {
  const mute = page.getByRole("button", { name: "Mute chat", exact: true });
  const b = await box(page, ".chat-head .chat-mute");
  assert.ok(b.height >= 44, `${tag}: Mute tap target is ${b.height}`);
  await mute.click();
  await page.getByRole("button", { name: "Unmute chat", exact: true }).waitFor();
  await page.getByRole("button", { name: "Unmute chat", exact: true }).click();
  await mute.waitFor();
}

test("circle chat: Mute sits right after the title, Messages on the far right", { timeout: 240_000 }, async () => {
  const { alex } = await seed();
  for (const [width, height] of SIZES) {
    const page = await openAs(alex.token, width, height);
    try {
      const tag = `circle ${width}x${height}`;
      await page.locator(".tabbar").getByRole("button", { name: /^Chat/ }).click();
      await page.locator(".chat-head .chat-mute").waitFor();
      const title = await box(page, ".chat-head h1");
      const mute = await box(page, ".chat-head .chat-mute");
      const msgs = await box(page, ".chat-head .chat-msgs");
      assert.ok(mute.left >= title.right && mute.left - title.right <= 16, `${tag}: Mute directly after the title`);
      assert.ok(Math.abs(mute.top - title.top) < 24, `${tag}: Mute on the title line`);
      assert.ok(msgs.left >= mute.right, `${tag}: Messages after Mute`);
      assert.ok(width - msgs.right <= 20, `${tag}: Messages on the far right, gap ${width - msgs.right}`);
      assert.ok(msgs.height >= 44, `${tag}: Messages tap target`);
      await shot(page, "circle", width, height);
      await toggleMute(page, tag);
    } finally {
      await page.context().close();
    }
  }
});

test("event chat: a long title truncates and Mute stays on the title line", { timeout: 240_000 }, async () => {
  const { bea } = await seed();
  for (const [width, height] of SIZES) {
    const page = await openAs(bea.token, width, height);
    try {
      const tag = `event ${width}x${height}`;
      await page.locator("article.card-now .chat-row").first().click();
      await page.locator(".chat-screen .chat-title").waitFor();
      const title = page.locator(".chat-head .chat-title");
      assert.ok(await title.evaluate((n) => n.scrollWidth > n.clientWidth), `${tag}: the long title is truncated`);
      assert.equal(await title.evaluate((n) => getComputedStyle(n).textOverflow), "ellipsis");
      const t = await box(page, ".chat-head h1");
      const mute = await box(page, ".chat-head .chat-mute");
      assert.ok(mute.left >= t.right && mute.left - t.right <= 16, `${tag}: Mute directly after the title`);
      assert.ok(mute.right <= width, `${tag}: Mute inside the screen`);
      assert.ok(mute.height < 60 && Math.abs(mute.top - t.top) < 24, `${tag}: Mute did not wrap below the title`);
      await shot(page, "event-long-title", width, height);
      await toggleMute(page, tag);
    } finally {
      await page.context().close();
    }
  }
});
