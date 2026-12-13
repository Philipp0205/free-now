import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { BrowserContext, Page } from "playwright-core";
import { skipWhatsNew } from "./whats-new-seen.js";
import { useHangry } from "./harness.js";
import { testEmail } from "../http.js";

/** Screenshots land in test/ui/screenshots/ios-install-guide/ (git-ignored). */
const SHOT_DIR = path.resolve("test/ui/screenshots/ios-install-guide");
const IOS_SAFARI = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";

const hangry = useHangry();

/** A fake person with a circle, made through the real API. */
async function person(): Promise<string> {
  const me = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Fake Ada" });
  await hangry.call("POST", "/api/circles", me.token, { name: "Fake circle" });
  return me.token as string;
}

/** An iPhone Safari context with the install dialog switched on. */
async function iphone(token: string, standalone: boolean): Promise<BrowserContext> {
  const context = await hangry.browser.newContext({
    viewport: { width: 360, height: 640 },
    isMobile: true,
    hasTouch: true,
    userAgent: IOS_SAFARI,
  });
  await skipWhatsNew(context);
  await context.addInitScript(({ value, installed }) => {
    localStorage.removeItem("fn_no_install_modal");
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_install_later", String(Date.now()));
    if (installed) Object.defineProperty(navigator, "standalone", { get: () => true });
  }, { value: token, installed: standalone });
  return context;
}

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, name) });
}

test("iPhone Safari: Install opens the guided overlay with three steps, and Got it closes it", { timeout: 60_000 }, async () => {
  const context = await iphone(await person(), false);
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.goto(hangry.baseUrl);
  await page.locator("nav.tabbar").waitFor();

  const dialog = page.getByRole("dialog", { name: "Install Spontaco" });
  await dialog.getByRole("button", { name: "Install", exact: true }).click();
  await dialog.waitFor({ state: "detached" });

  const guide = page.getByRole("dialog", { name: "Add Spontaco to your Home Screen" });
  await guide.waitFor();
  const steps = await guide.locator(".ios-guide-steps li").allInnerTexts();
  assert.equal(steps.length, 3);
  assert.match(steps[0], /Tap Share/);
  assert.match(steps[1], /Tap Add to Home Screen/);
  assert.match(steps[1], /Scroll down if you don't see it/);
  assert.match(steps[2], /Tap Add/);
  assert.equal(await guide.locator(".ios-guide-icon svg").count(), 3, "one icon per step");
  assert.equal(await page.locator(".ios-guide-arrow.bottom").count(), 1, "the arrow points at Share at the bottom on iPhone");
  const got = await guide.getByRole("button", { name: "Got it" }).boundingBox();
  assert.ok(got && got.height >= 44, "Got it is a comfortable tap target");
  await shot(page, "iphone-w360.png");

  await guide.getByRole("button", { name: "Got it" }).click();
  await guide.waitFor({ state: "detached" });
  assert.equal(await page.locator(".ios-guide-arrow").count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test("iPhone Safari: the scrim closes the guided overlay", { timeout: 60_000 }, async () => {
  const context = await iphone(await person(), false);
  const page = await context.newPage();
  await page.goto(hangry.baseUrl);
  await page.locator("nav.tabbar").waitFor();
  await page.getByRole("dialog", { name: "Install Spontaco" }).getByRole("button", { name: "Install", exact: true }).click();
  const guide = page.getByRole("dialog", { name: "Add Spontaco to your Home Screen" });
  await guide.waitFor();
  await page.locator(".ios-guide-scrim").click({ position: { x: 8, y: 8 } });
  await guide.waitFor({ state: "detached" });
  await context.close();
});

test("iPhone home-screen app (navigator.standalone): no install dialog and no overlay", { timeout: 60_000 }, async () => {
  const context = await iphone(await person(), true);
  const page = await context.newPage();
  await page.goto(hangry.baseUrl);
  await page.locator("nav.tabbar").waitFor();
  await page.waitForTimeout(900);
  assert.equal(await page.getByRole("dialog", { name: "Install Spontaco" }).count(), 0);
  assert.equal(await page.locator(".ios-guide").count(), 0);
  await context.close();
});
