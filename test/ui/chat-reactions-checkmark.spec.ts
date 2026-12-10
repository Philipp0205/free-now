import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { skipWhatsNew } from "./whats-new-seen.js";
import { UA, useHangry } from "./harness.js";
import { testEmail } from "../http.js";

// Fake people and messages only. Screenshots go to test/ui/screenshots/reactions (gitignored).
const shotsDir = path.resolve("test/ui/screenshots/reactions");
const hangry = useHangry({ tz: "UTC" });

async function longPress(page: Page, selector: string) {
  const box = await page.locator(selector).boundingBox();
  assert.ok(box, "message is on screen");
  const point = { x: Math.round(box.x + 20), y: Math.round(box.y + box.height / 2) };
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
  await page.waitForTimeout(600);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
}

const reactionPost = (page: Page) => page.waitForResponse((response) => response.url().includes("/reactions") && response.request().method() === "POST");

for (const [width, height] of [[390, 844], [320, 568]]) {
  test(`the picker's check mark and the quick 😍 react at ${width}x${height}`, { timeout: 150_000 }, async () => {
    const alex = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Alex" });
    const { circle } = await hangry.call("POST", "/api/circles", alex.token, { name: "Friends" });
    const ada = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Ada", code: circle.inviteCode });
    hangry.confirmEmails();
    await hangry.call("POST", "/api/circles/chat", ada.token, { text: "Dinner is sorted" });
    const context = await hangry.browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, userAgent: UA });
    await skipWhatsNew(context);
    await context.addInitScript((value) => {
      localStorage.setItem("fn_token", value);
      localStorage.setItem("fn_install_later", String(Date.now()));
    }, alex.token);
    const page = await context.newPage();
    const toasts: string[] = [];
    page.on("pageerror", (error) => toasts.push(error.message));
    try {
      fs.mkdirSync(shotsDir, { recursive: true });
      await page.goto(hangry.baseUrl);
      await page.locator(".tabbar").waitFor();
      await page.locator(".tabbar").getByRole("button", { name: /^Chat/ }).click();
      const row = page.locator(".chat-msg", { hasText: "Dinner is sorted" });
      await row.waitFor();
      await page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => null))));
      await page.waitForTimeout(500);

      await longPress(page, ".chat-msg:has-text('Dinner is sorted') p");
      const bar = row.locator(".react-bar");
      await bar.waitFor();
      await page.waitForTimeout(750);
      const barBox = (await bar.boundingBox())!;
      assert.ok(barBox.x >= 0 && barBox.x + barBox.width <= width, `the bar fits: ${JSON.stringify(barBox)}`);
      await page.screenshot({ path: path.join(shotsDir, `bar-${width}x${height}.png`) });

      await bar.locator(".react-more").tap();
      const picker = row.locator("emoji-picker");
      await picker.waitFor();
      const search = picker.locator("input.search");
      await search.tap();
      await search.pressSequentially("check mark");
      const checkButton = picker.locator('button.emoji[aria-label*="check mark button"]').first();
      await checkButton.waitFor({ timeout: 10_000 });
      const added = reactionPost(page);
      await checkButton.tap();
      const response = await added;
      assert.equal(response.status(), 200);
      await row.locator('.react-pill[data-emoji="\u2705"]').waitFor();
      assert.equal(await page.locator(".toast").count(), 0, "no error toast");
      await page.screenshot({ path: path.join(shotsDir, `checkmark-${width}x${height}.png`) });

      await page.waitForTimeout(750);
      await longPress(page, ".chat-msg:has-text('Dinner is sorted') p");
      await bar.waitFor();
      await page.waitForTimeout(750);
      const loved = reactionPost(page);
      await bar.getByRole("button", { name: "React 😍" }).tap();
      assert.equal((await loved).status(), 200);
      await row.locator('.react-pill[data-emoji="😍"]').waitFor();
      assert.deepEqual(toasts, []);
    } finally {
      await context.close();
    }
  });
}
