import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { skipWhatsNew } from "./whats-new-seen.js";
import { SIZES, UA, useHangry, waitForEventChat } from "./harness.js";
import { testEmail } from "../http.js";
// Fake people only. Screenshots go to test/ui/screenshots (gitignored).
const shotsDir = path.resolve("test/ui/screenshots/notif-open-chat");
const hangry = useHangry({ tz: "UTC" });
const { call } = hangry;

async function seed() {
  const alex = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Alex" });
  const circle = await call("POST", "/api/circles", alex.token, { name: "Testers" });
  const ada = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Ada", code: circle.circle.inviteCode });
  return { alex, ada };
}

async function openAs(token: string, width: number, height: number): Promise<Page> {
  const context = await hangry.browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, userAgent: UA });
  await skipWhatsNew(context);
  await context.addInitScript((value) => localStorage.setItem("fn_token", value), token);
  const page = await context.newPage();
  await page.goto(hangry.baseUrl);
  return page;
}

async function dismissLater(page: Page) {
  const later = page.locator(".sheet button.btn.ghost", { hasText: "Not now" });
  if (await later.waitFor({ timeout: 1500 }).then(() => true).catch(() => false)) await later.click();
}

for (const [width, height] of SIZES) {
  test(`the in-app banner and a push tap message open the event chat at ${width}x${height}`, { timeout: 120_000 }, async () => {
    const { alex, ada } = await seed();
    fs.mkdirSync(shotsDir, { recursive: true });
    const shot = (page: Page, name: string) => page.screenshot({ path: path.join(shotsDir, `${name}-${width}.png`) });
    const page = await openAs(ada.token, width, height);
    try {
      await dismissLater(page);
      await page.locator(".tabbar").waitFor();
      const made = await call("POST", "/api/plans", alex.token, { note: `Pizza night ${width}`, time: "19:30" });
      const banner = page.locator(".banner").first();
      await banner.waitFor({ timeout: 15_000 });
      await shot(page, "banner");
      await banner.click();
      await waitForEventChat(page, `Pizza night ${width}`);
      await shot(page, "banner-opens-chat");
      await page.getByRole("button", { name: "Back", exact: true }).click();
      await page.locator(".chat-screen").waitFor({ state: "detached" });

      // What the worker posts to an open window on a push tap.
      await page.evaluate((url) => {
        navigator.serviceWorker.dispatchEvent(new MessageEvent("message", { data: { type: "open-url", url } }));
      }, `/?chat=plan:${made.plan.id}`);
      await waitForEventChat(page, `Pizza night ${width}`);
      await shot(page, "push-message-opens-chat");
      assert.equal(await page.evaluate(() => location.search), "", "the address bar stays clean");
    } finally {
      await page.context().close();
    }
  });
}
