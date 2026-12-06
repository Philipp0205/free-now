import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { BrowserContext, Locator, Page } from "playwright-core";
import { skipWhatsNew } from "./whats-new-seen.js";
import { SIZES, UA, useHangry } from "./harness.js";
import { testEmail } from "../http.js";

// Fake people and messages only. Screenshots go to test/ui/screenshots (gitignored).
const shotsDir = path.resolve("test/ui/screenshots/chat-pins");
const hangry = useHangry({ tz: "UTC" });
const SYNC = { timeout: 20_000 };

async function post(pathname: string, body: unknown, token?: string) {
  return hangry.call("POST", pathname, token, body);
}

async function longPress(page: Page, locator: Locator) {
  const box = await locator.boundingBox();
  assert.ok(box, "message is on screen");
  const point = { x: Math.round(box.x + 20), y: Math.round(box.y + box.height / 2) };
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
  await page.waitForTimeout(600);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
}

async function openChat(width: number, height: number, token: string, errors: string[]): Promise<{ page: Page; context: BrowserContext }> {
  const context = await hangry.browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, userAgent: UA });
  await skipWhatsNew(context);
  await context.addInitScript((value) => {
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_install_later", String(Date.now()));
  }, token);
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(hangry.baseUrl);
  await page.locator(".tabbar").waitFor();
  await page.locator("article", { has: page.locator("h3", { hasText: "Ramen" }) }).locator(".chat-row").click();
  await page.locator(".chat-screen").waitFor();
  return { page, context };
}

/** Long-press a message and tap Pin or Unpin in its bar. */
async function barAction(page: Page, text: string, label: "Pin" | "Unpin") {
  const row = page.locator(".chat-msg", { hasText: text });
  await page.bringToFront();
  await row.scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await longPress(page, row.locator("p").first());
  const bar = row.locator(".react-bar");
  await bar.waitFor();
  await page.waitForTimeout(750);
  await bar.getByRole("button", { name: label, exact: true }).tap();
  await bar.waitFor({ state: "detached" });
}

for (const [width, height] of SIZES) {
  test(`pinned messages: bar, jump, cycle, unpin and delete at ${width}x${height}`, { timeout: 180_000 }, async () => {
    const alex = await post("/api/auth/start", { email: testEmail(), name: "Alex" });
    const { circle } = await post("/api/circles", { name: "Friends" }, alex.token);
    const bea = await post("/api/auth/start", { email: testEmail(), name: "Bea", code: circle.inviteCode });
    hangry.confirmEmails();
    const social = await post("/api/socials", { note: "Ramen" }, alex.token);
    const chatPath = `/api/socials/${social.social.id}/chat`;
    await post(`/api/socials/${social.social.id}/reply`, { reply: "in" }, bea.token);
    const ids: Record<string, string> = {};
    for (const text of ["Bring snacks", "Doors at 8", "Parking is behind the shop"]) {
      const sent = await post(chatPath, { text }, alex.token);
      ids[text] = sent.chat.messages.find((item: { text: string }) => item.text === text).id;
    }
    const errors: string[] = [];
    const a = await openChat(width, height, alex.token, errors);
    const b = await openChat(width, height, bea.token, errors);
    try {
      fs.mkdirSync(shotsDir, { recursive: true });
      const shot = (page: Page, name: string) => page.screenshot({ path: path.join(shotsDir, `${name}-${width}x${height}.png`) });
      assert.equal(await a.page.locator(".pin-bar").count(), 0, "no bar before a pin");

      // Alex pins one message from the message bar: the bar shows for him, and live for Bea.
      await barAction(a.page, "Bring snacks", "Pin");
      const barA = a.page.locator(".pin-bar");
      await barA.waitFor();
      assert.match((await barA.textContent()) ?? "", /You\s*Bring snacks/);
      assert.equal(await a.page.locator(".pin-count").count(), 0, "one pin shows no count");
      await a.page.locator(".chat-system", { hasText: "Alex pinned a message" }).waitFor();
      const barB = b.page.locator(".pin-bar");
      await b.page.bringToFront();
      await barB.waitFor(SYNC);
      assert.match((await barB.textContent()) ?? "", /Alex\s*Bring snacks/);
      await shot(b.page, "bar-one");

      // Tap the bar: scrolls to the message and highlights it.
      await barB.locator(".pin-bar-main").tap();
      await b.page.locator(".chat-msg.flash", { hasText: "Bring snacks" }).waitFor();
      await shot(b.page, "jump-flash");

      // Two more pins: newest first with a count, taps cycle through the older ones and wrap.
      await barAction(a.page, "Doors at 8", "Pin");
      await barAction(a.page, "Parking is behind the shop", "Pin");
      await b.page.bringToFront();
      await b.page.locator(".pin-count", { hasText: "1/3" }).waitFor(SYNC);
      assert.match((await barB.textContent()) ?? "", /Parking is behind the shop/);
      const box = await barB.boundingBox();
      assert.ok(box && box.height < 60, "the bar stays slim");
      assert.ok(box.x >= 0 && box.x + box.width <= width, "the bar fits the width");
      await shot(b.page, "bar-three");
      const main = barB.locator(".pin-bar-main");
      await main.tap();
      await b.page.locator(".chat-msg.flash", { hasText: "Parking is behind" }).waitFor();
      await b.page.locator(".pin-count", { hasText: "2/3" }).waitFor();
      assert.match((await barB.textContent()) ?? "", /Doors at 8/);
      await main.tap();
      await b.page.locator(".chat-msg.flash", { hasText: "Doors at 8" }).waitFor();
      await b.page.locator(".pin-count", { hasText: "3/3" }).waitFor();
      await main.tap();
      await b.page.locator(".chat-msg.flash", { hasText: "Bring snacks" }).waitFor();
      await b.page.locator(".pin-count", { hasText: "1/3" }).waitFor();

      // Unpin from the bar's own button: the newest pin goes, the count drops.
      await a.page.bringToFront();
      await a.page.locator(".pin-count", { hasText: "1/3" }).waitFor();
      await barA.locator(".pin-bar-unpin").tap();
      await a.page.locator(".pin-count", { hasText: "1/2" }).waitFor();
      assert.match((await barA.textContent()) ?? "", /Doors at 8/);
      await b.page.bringToFront();
      await b.page.locator(".pin-count", { hasText: /\/2$/ }).waitFor(SYNC);
      await shot(a.page, "unpinned-from-bar");

      // Unpin from the message bar: it offers Unpin for a pinned message.
      await barAction(a.page, "Doors at 8", "Unpin");
      await a.page.locator(".pin-count").waitFor({ state: "detached" });
      assert.match((await barA.textContent()) ?? "", /Bring snacks/);
      await b.page.bringToFront();
      await b.page.locator(".pin-count").waitFor({ state: "detached", ...SYNC });
      await shot(b.page, "bar-after-unpin");

      // Deleting a pinned message drops its pin, and the bar with it.
      await hangry.call("DELETE", `/api/messages/${ids["Bring snacks"]}`, alex.token);
      await b.page.locator(".pin-bar").waitFor({ state: "detached", ...SYNC });
      await a.page.bringToFront();
      await a.page.locator(".pin-bar").waitFor({ state: "detached", ...SYNC });
      await shot(a.page, "after-delete");

      assert.deepEqual(errors, [], "no page errors");
    } finally {
      await a.context.close();
      await b.context.close();
    }
  });
}
