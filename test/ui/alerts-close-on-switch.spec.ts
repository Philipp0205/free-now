import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { skipWhatsNew } from "./whats-new-seen.js";
import { SIZES, UA, useHangry } from "./harness.js";
import { testEmail } from "../http.js";

/** Screenshots go here (gitignored). */
const SHOT_DIR = path.resolve("test/ui/screenshots/alerts-close-on-switch");

const hangry = useHangry();
const { call } = hangry;

async function phone(width: number, height: number, token: string, circleId: string) {
  const context = await hangry.browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, userAgent: UA });
  await skipWhatsNew(context);
  await context.addInitScript(([value, circle]) => {
    if (sessionStorage.getItem("acs_seeded")) return;
    sessionStorage.setItem("acs_seeded", "1");
    localStorage.setItem("fn_install_later", String(Date.now()));
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_circle", circle);
  }, [token, circleId]);
  await context.route("https://*.tile.openstreetmap.org/**", (route) => route.fulfill({ status: 204, body: "" }));
  return context.newPage();
}

async function dismiss(page: Page) {
  const later = page.locator(".sheet button.btn.ghost", { hasText: "Not now" });
  if (await later.waitFor({ timeout: 1500 }).then(() => true).catch(() => false)) await later.click();
}

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}-w${page.viewportSize()!.width}.png`) });
}

const heading = (page: Page, text: string) => page.locator("h1.screen-title", { hasText: new RegExp(`^${text}$`) });
const tab = (page: Page, name: string) => page.locator("nav.tabbar").getByRole("button", { name, exact: true });
const bell = (page: Page) => page.locator('.screen-head button.icon-btn[aria-label^="Alerts"]');

async function back(page: Page) {
  const url = page.url();
  await page.evaluate(() => history.back());
  await page.waitForTimeout(150);
  assert.equal(page.url(), url, "Back stayed inside the app");
  await page.locator("#app .phone").waitFor();
}

const overlayEntry = (page: Page) => page.evaluate(() => Boolean(history.state && "hangryOverlay" in history.state));

async function switchTo(page: Page, name: string) {
  await page.getByRole("button", { name: "Switch circle" }).click();
  await page.locator(".circle-menu").waitFor();
  await page.locator(".circle-menu button", { hasText: name }).click();
  await page.locator(".circle-menu").waitFor({ state: "detached" });
  await page.locator(".circle-switch-btn > span", { hasText: name }).first().waitFor();
}

async function setup(width: number) {
  const bea = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Bea" });
  const a = (await call("POST", "/api/circles", bea.token, { name: `Home ${width}` })).circle;
  const b = (await call("POST", "/api/circles", bea.token, { name: `Uni ${width}` })).circle;
  return { token: bea.token as string, a, b };
}

for (const [width, height] of SIZES) {
  test(`at ${width}: switching circles closes Alerts and returns to Now, then Back stays sane`, { timeout: 120_000 }, async () => {
    const { token, a, b } = await setup(width);
    const page = await phone(width, height, token, a.id);
    try {
      await page.goto(hangry.baseUrl);
      await dismiss(page);
      await heading(page, "Now").waitFor();
      await bell(page).click();
      await heading(page, "Alerts").waitFor();
      await switchTo(page, `Uni ${width}`);
      await heading(page, "Now").waitFor();
      assert.equal(await heading(page, "Alerts").count(), 0);
      await shot(page, "closed-on-switch");
      await page.waitForFunction(() => !(history.state && "hangryOverlay" in history.state));

      // The Alerts history entry went with it: Alerts leaves no overlay entry behind.
      assert.equal(await overlayEntry(page), false);

      // Alerts still opens and Back closes it normally.
      await bell(page).click();
      await heading(page, "Alerts").waitFor();
      await back(page);
      await heading(page, "Now").waitFor();
      assert.equal(await overlayEntry(page), false);
    } finally {
      await page.context().close();
    }
  });

  test(`at ${width}: switching circles closes Alerts opened from You and shows You`, { timeout: 120_000 }, async () => {
    const { token, a, b } = await setup(width);
    const page = await phone(width, height, token, a.id);
    try {
      await page.goto(hangry.baseUrl);
      await dismiss(page);
      await tab(page, "You").click();
      await heading(page, "You").waitFor();
      await bell(page).click();
      await heading(page, "Alerts").waitFor();
      await switchTo(page, `Uni ${width}`);
      await heading(page, "You").waitFor();
      assert.equal(await heading(page, "Alerts").count(), 0);
      await shot(page, "closed-to-you");
      await back(page);
      await heading(page, "Now").waitFor();
      assert.equal(await overlayEntry(page), false);
    } finally {
      await page.context().close();
    }
  });

  test(`at ${width}: a deep link to another circle closes Alerts, and closing its chat leaves Alerts closed`, { timeout: 120_000 }, async () => {
    const { token, a, b } = await setup(width);
    const page = await phone(width, height, token, a.id);
    try {
      await page.goto(hangry.baseUrl);
      await dismiss(page);
      await heading(page, "Now").waitFor();
      await bell(page).click();
      await heading(page, "Alerts").waitFor();
      const url = `/?circle=${b.id}&chat=circle`;
      await page.evaluate((link) => {
        navigator.serviceWorker.dispatchEvent(new MessageEvent("message", { data: { type: "open-url", url: link } }));
      }, url);
      await page.locator(".chat-screen").waitFor();
      await shot(page, "deep-link-chat");
      await page.locator(".chat-screen").getByRole("button", { name: "Back", exact: true }).tap();
      await page.locator(".chat-screen").waitFor({ state: "detached" });
      await heading(page, "Now").waitFor();
      assert.equal(await heading(page, "Alerts").count(), 0);
      await page.waitForFunction(() => !(history.state && "hangryOverlay" in history.state));
    } finally {
      await page.context().close();
    }
  });
}
