import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { skipWhatsNew } from "./whats-new-seen.js";
import { UA, useHangry } from "./harness.js";
import { testEmail } from "../http.js";

// Fake people only. Screenshots go to test/ui/screenshots (gitignored).
const SHOT_DIR = path.resolve("test/ui/screenshots/swipe-reply");
const hangry = useHangry({ tz: "UTC" });
const { call } = hangry;

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}-w${page.viewportSize()!.width}.png`) });
}

/** Alice and Bea share a circle; Bea has already said one thing. */
async function seed(label: string) {
  const alice = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Alice" });
  const { circle } = await call("POST", "/api/circles", alice.token, { name: `Live ${label}` });
  const bea = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Bea", code: circle.inviteCode });
  await call("POST", "/api/circles/chat", bea.token, { text: "First from Bea" });
  return { alice, bea, circle };
}

async function phone(token: string, circleId: string): Promise<Page> {
  const context = await hangry.browser.newContext({ viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true, userAgent: UA });
  await skipWhatsNew(context);
  await context.addInitScript(([value, circle]) => {
    localStorage.setItem("fn_install_later", String(Date.now()));
    localStorage.setItem("fn_installed", "1");
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_circle", circle);
  }, [token, circleId]);
  const page = await context.newPage();
  await page.goto(hangry.baseUrl);
  await page.locator(".tabbar").waitFor();
  await page.locator(".tabbar").getByRole("button", { name: /^Chat/ }).click();
  await page.locator(".chat-compose").waitFor();
  await page.locator(".chat-msg", { hasText: "First from Bea" }).waitFor();
  return page;
}

/** A finger drag to the right across a message, the way a thumb starts a reply. */
async function swipeRight(page: Page, text: string) {
  const box = (await page.locator(".chat-msg", { hasText: text }).boundingBox())!;
  const x = Math.round(box.x + 30);
  const y = Math.round(box.y + box.height / 2);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  for (let dx = 10; dx <= 110; dx += 10) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + dx, y: y + 1 }] });
    await page.waitForTimeout(16);
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
}

const focused = (page: Page) => page.evaluate(() => document.activeElement?.id === "chat-input");

test("a friend's message shows up while the composer has focus and its text", { timeout: 120_000 }, async () => {
  const { alice, bea, circle } = await seed("typing");
  const page = await phone(alice.token, circle.id);
  try {
    await page.locator("#chat-input").tap();
    await page.keyboard.insertText("half a thought");
    await call("POST", "/api/circles/chat", bea.token, { text: "Posted while you type" });
    await page.locator(".chat-msg", { hasText: "Posted while you type" }).waitFor({ timeout: 10_000 });
    assert.equal(await focused(page), true, "the composer keeps focus");
    assert.equal(await page.locator("#chat-input").inputValue(), "half a thought");
    await shot(page, "typing-new-message");

    // Losing focus later must not hide anything either.
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    await call("POST", "/api/circles/chat", bea.token, { text: "Posted after blur" });
    await page.locator(".chat-msg", { hasText: "Posted after blur" }).waitFor({ timeout: 10_000 });
    assert.equal(await page.locator(".chat-msg", { hasText: "Posted while you type" }).count(), 1);
    assert.equal(await page.locator(".chat-msg", { hasText: "First from Bea" }).count(), 1);
  } finally {
    await page.context().close();
  }
});

test("a started reply survives a new message and swiping the new one replaces it", { timeout: 120_000 }, async () => {
  const { alice, bea, circle } = await seed("reply");
  const page = await phone(alice.token, circle.id);
  try {
    await swipeRight(page, "First from Bea");
    const preview = page.locator(".reply-preview");
    await preview.waitFor();
    assert.ok((await preview.innerText()).includes("First from Bea"));
    await call("POST", "/api/circles/chat", bea.token, { text: "Newer from Bea" });
    await page.locator(".chat-msg", { hasText: "Newer from Bea" }).waitFor({ timeout: 10_000 });
    assert.ok((await preview.innerText()).includes("First from Bea"), "the reply is still started");
    await shot(page, "reply-kept");
    await swipeRight(page, "Newer from Bea");
    await page.locator(".reply-preview", { hasText: "Newer from Bea" }).waitFor();
    assert.equal(await page.locator(".reply-preview", { hasText: "First from Bea" }).count(), 0);
    await shot(page, "reply-replaced");
  } finally {
    await page.context().close();
  }
});
