import assert from "node:assert/strict";
import { test } from "@playwright/test";
import type { BrowserContext, Page } from "playwright-core";
import { skipWhatsNew } from "./whats-new-seen.js";
import { UA, useHangry } from "./harness.js";

const hangry = useHangry();

/** Replaces navigator.serviceWorker.ready with a fake registration that holds three delivered notifications. */
const FAKE_REGISTRATION = `(() => {
  const tray = { closed: 0, listed: 0, cleared: 0 };
  window.__tray = tray;
  const notes = [1, 2, 3].map(() => ({ close() { tray.closed += 1; } }));
  const registration = { getNotifications: async () => { tray.listed += 1; return notes; } };
  Object.defineProperty(navigator.serviceWorker, "ready", { get: () => Promise.resolve(registration) });
  navigator.clearAppBadge = async () => { tray.cleared += 1; };
})();`;

async function phone(granted: boolean): Promise<{ context: BrowserContext; page: Page }> {
  const context = await hangry.browser.newContext({ viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true, userAgent: UA });
  if (granted) await context.grantPermissions(["notifications"], { origin: hangry.baseUrl });
  await skipWhatsNew(context);
  await context.addInitScript(FAKE_REGISTRATION);
  const page = await context.newPage();
  await page.goto(hangry.baseUrl);
  return { context, page };
}

const counts = (page: Page) => page.evaluate(() => ({ ...(window as unknown as { __tray: object }).__tray }));

/** Makes the page look hidden, then visible again, the way a returning PWA does. */
async function backToFront(page: Page): Promise<void> {
  await page.evaluate(() => {
    for (const [hidden, state] of [[true, "hidden"], [false, "visible"]] as const) {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
      document.dispatchEvent(new Event("visibilitychange"));
    }
  });
}

test("with notifications allowed, the page closes every delivered notification and clears the badge on load and on return", async () => {
  const { context, page } = await phone(true);
  assert.equal(await page.evaluate(() => Notification.permission), "granted");
  await page.waitForFunction(() => (window as unknown as { __tray: { cleared: number } }).__tray.cleared >= 1);
  await page.waitForTimeout(300);
  // Load and the first pageshow may both clean, so count relative to this point.
  const first = await counts(page) as { closed: number; listed: number; cleared: number };
  assert.ok(first.cleared >= 1 && first.closed === first.listed * 3, "every listed notification was closed");
  await backToFront(page);
  await page.waitForFunction((n) => (window as unknown as { __tray: { cleared: number } }).__tray.cleared > n, first.cleared);
  const second = await counts(page) as { closed: number; listed: number; cleared: number };
  assert.equal(second.closed, second.listed * 3);
  assert.ok(second.closed > first.closed);
  await context.close();
});

test("without the notification permission, the page leaves the tray and the badge alone", async () => {
  const { context, page } = await phone(false);
  assert.notEqual(await page.evaluate(() => Notification.permission), "granted");
  await backToFront(page);
  await page.waitForTimeout(500);
  assert.deepEqual(await counts(page), { closed: 0, listed: 0, cleared: 0 });
  await context.close();
});
