import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { BrowserContext, Page } from "playwright-core";
import { skipWhatsNew } from "./whats-new-seen.js";
import { SIZES, UA, openYouSection, useHangry } from "./harness.js";
import { testEmail } from "../http.js";
/** Screenshots land in test/ui/screenshots/install-modal/ (git-ignored). */
const SHOT_DIR = path.resolve("test/ui/screenshots/install-modal");
const IOS_SAFARI = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";
const ANDROID_FIREFOX = "Mozilla/5.0 (Android 14; Mobile; rv:128.0) Gecko/128.0 Firefox/128.0";
const ANDROID_SAMSUNG = "Mozilla/5.0 (Linux; Android 14; SAMSUNG SM-S911B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36";
const DESKTOP = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36";
const STANDALONE = `(() => {
  const real = window.matchMedia.bind(window);
  window.matchMedia = function (query) {
    if (/display-mode:\\s*standalone/.test(query)) {
      return { matches: true, media: query, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() { return false; } };
    }
    return real(query);
  };
  Object.defineProperty(navigator, "standalone", { get() { return true; } });
})();`;

const hangry = useHangry();
const { call } = hangry;

let people = 0;
/** A fake person with a circle, made through the real API. */
async function person(): Promise<string> {
  people += 1;
  const me = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: `Fake Ada ${people}` });
  await call("POST", "/api/circles", me.token, { name: "Fake circle" });
  return me.token as string;
}

type PhoneOptions = {
  userAgent?: string;
  token?: string;
  standalone?: boolean;
  /** Skips the blocking notification sheet, like the other specs, so only the install dialog is in play. */
  later?: boolean;
};

/** A phone context with the install dialog switched on: the harness sets fn_no_install_modal, this spec removes it. */
async function phone(width: number, height: number, opts: PhoneOptions = {}): Promise<BrowserContext> {
  const context = await hangry.browser.newContext({
    viewport: { width, height },
    isMobile: true,
    hasTouch: true,
    userAgent: opts.userAgent ?? UA,
  });
  await skipWhatsNew(context);
  await context.addInitScript(({ token, later }) => {
    // Nothing else is written to storage on a reload, so a dialog that comes back is not remembered anywhere.
    localStorage.removeItem("fn_no_install_modal");
    if (token) localStorage.setItem("fn_token", token);
    if (later) localStorage.setItem("fn_install_later", String(Date.now()));
  }, { token: opts.token ?? "", later: opts.later ?? true });
  if (opts.standalone) await context.addInitScript(STANDALONE);
  return context;
}

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, name), mask: [page.locator(".code-block")], maskColor: "#3a3a3c" });
}

function watch(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  return errors;
}

/** A stand-in for Chrome's beforeinstallprompt; window.prompted counts calls to prompt(). */
async function fireInstallPrompt(page: Page, outcome = "dismissed") {
  await page.evaluate((result) => {
    const event = new Event("beforeinstallprompt", { cancelable: true }) as Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
    const w = window as unknown as { prompted?: number };
    w.prompted = w.prompted ?? 0;
    event.prompt = async () => { w.prompted = (w.prompted ?? 0) + 1; };
    event.userChoice = Promise.resolve({ outcome: result });
    window.dispatchEvent(event);
  }, outcome);
}

const prompted = (page: Page) => page.evaluate(() => (window as unknown as { prompted?: number }).prompted ?? 0);
/** The install dialog. */
const dialogOf = (page: Page) => page.getByRole("dialog", { name: "Install Spontaco" });
const closeIn = (page: Page) => dialogOf(page).getByRole("button", { name: "Close", exact: true });

async function signedIn(page: Page) {
  await page.goto(hangry.baseUrl);
  await page.locator("nav.tabbar").waitFor();
}

/** The dialog sits inside the viewport at this size, Close and the X are easy to tap, and nothing scrolls sideways. */
async function assertFits(page: Page, width: number, height: number) {
  const box = await dialogOf(page).boundingBox();
  assert.ok(box, "the dialog has a box");
  assert.ok(box.x >= 0 && box.x + box.width <= width + 0.5, `the dialog fits across ${width}`);
  assert.ok(box.y >= 0 && box.y + box.height <= height + 0.5, `the dialog fits down ${height}`);
  for (const target of [closeIn(page), dialogOf(page).getByRole("button", { name: "Close install dialog" })]) {
    const hit = await target.boundingBox();
    assert.ok(hit && hit.height >= 44 && hit.width >= 44, "comfortable tap targets");
  }
  const fit = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  assert.equal(fit.scroll, fit.client, `no horizontal scroll at ${width}`);
}

for (const [width, height] of SIZES) {
  test(`at ${width}: the install dialog shows when not installed, closes for this page, and returns on reload`, { timeout: 60_000 }, async () => {
    const token = await person();
    const welcomeContext = await phone(width, height);
    const welcome = await welcomeContext.newPage();
    await welcome.goto(hangry.baseUrl);
    await welcome.locator("#name").waitFor();
    await welcome.waitForTimeout(500);
    assert.equal(await dialogOf(welcome).count(), 0, "no install dialog on the welcome screen");
    await welcomeContext.close();

    const context = await phone(width, height, { token });
    const page = await context.newPage();
    const errors = watch(page);
    await signedIn(page);
    const dialog = dialogOf(page);
    await dialog.waitFor();
    assert.equal(await dialog.getByRole("button", { name: "Install", exact: true }).count(), 0, "no browser prompt yet: menu steps, no button");
    assert.match(await dialog.innerText(), /Install app or Add to Home screen/);
    await assertFits(page, width, height);
    await shot(page, `menu-steps-w${width}.png`);

    // The browser offers its prompt: the dialog gets a native Install button.
    await fireInstallPrompt(page);
    await dialog.getByRole("button", { name: "Install", exact: true }).waitFor();
    assert.equal(await dialog.locator(".guide-steps li").count(), 0, "one button replaces the menu steps");
    await assertFits(page, width, height);
    await shot(page, `install-button-w${width}.png`);

    await closeIn(page).click();
    await dialog.waitFor({ state: "detached" });
    // A render from other activity must not bring it back during the same page.
    await page.locator(".tabbar").getByRole("button", { name: "Events", exact: true }).click();
    await page.locator(".tabbar").getByRole("button", { name: "Now", exact: true }).click();
    await page.waitForTimeout(500);
    assert.equal(await dialog.count(), 0, "closed for this page");
    assert.equal(await page.evaluate(() => Object.keys(localStorage).filter((key) => /install|banner/i.test(key)).sort().join()), "fn_install_later", "closing writes nothing to localStorage");
    assert.equal(await page.evaluate(() => sessionStorage.length), 0, "nothing in sessionStorage either");

    await page.reload();
    await page.locator("nav.tabbar").waitFor();
    await dialog.waitFor();
    assert.deepEqual(errors, []);
    await context.close();
  });
}

test("the X, Close, the scrim and Escape each close the dialog for this page", { timeout: 90_000 }, async () => {
  const token = await person();
  const context = await phone(360, 640, { token });
  const errors: string[] = [];
  for (const how of ["x", "close", "scrim", "escape"]) {
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(String(error)));
    await signedIn(page);
    const dialog = dialogOf(page);
    await dialog.waitFor();
    if (how === "x") await dialog.getByRole("button", { name: "Close install dialog" }).click();
    if (how === "close") await closeIn(page).click();
    if (how === "scrim") await page.locator(".scrim").click({ position: { x: 8, y: 8 } });
    if (how === "escape") await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    await page.waitForTimeout(400);
    assert.equal(await dialog.count(), 0, `${how}: stays closed on this page`);
    await page.close();
  }
  assert.deepEqual(errors, []);
  await context.close();
});

test("the flag fn_no_install_modal keeps the dialog away, and every harness context sets it", { timeout: 60_000 }, async () => {
  const token = await person();
  const context = await hangry.browser.newContext({ viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true, userAgent: UA });
  await skipWhatsNew(context);
  await context.addInitScript((value) => localStorage.setItem("fn_token", value), token);
  const page = await context.newPage();
  await signedIn(page);
  assert.equal(await page.evaluate(() => localStorage.getItem("fn_no_install_modal")), "1", "the harness sets the flag");
  await page.waitForTimeout(900);
  assert.equal(await dialogOf(page).count(), 0, "no dialog while the flag is set");
  await context.close();

  const direct = await hangry.browser.newPage();
  await direct.goto(hangry.baseUrl);
  assert.equal(await direct.evaluate(() => localStorage.getItem("fn_no_install_modal")), "1", "newPage contexts get it too");
  await direct.close();
});

test("the setup screen and the notification sheet do not stack with the install dialog", { timeout: 60_000 }, async () => {
  const fresh = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Fake Bea" });
  const setupContext = await phone(360, 640, { token: fresh.token });
  const setup = await setupContext.newPage();
  await setup.goto(hangry.baseUrl);
  await setup.locator("#circle-name").waitFor();
  await setup.waitForTimeout(500);
  assert.equal(await dialogOf(setup).count(), 0, "no dialog while the circle setup is showing");
  await setupContext.close();

  const token = await person();
  const context = await phone(360, 640, { token, later: false });
  const page = await context.newPage();
  const errors = watch(page);
  await page.goto(hangry.baseUrl);
  const sheet = page.getByRole("dialog", { name: "Get started" });
  await sheet.waitFor();
  assert.equal(await dialogOf(page).count(), 0, "no install dialog behind the notification sheet");
  await sheet.getByRole("button", { name: "Not now" }).click();
  await sheet.waitFor({ state: "detached" });
  await dialogOf(page).waitFor();
  assert.deepEqual(errors, []);
  await context.close();
});

test("the dialog stays out of chat and the past list, and does not come back after it was closed", { timeout: 60_000 }, async () => {
  const token = await person();
  const context = await phone(360, 640, { token });
  const page = await context.newPage();
  const errors = watch(page);
  await signedIn(page);
  await closeIn(page).click();
  await dialogOf(page).waitFor({ state: "detached" });
  await page.locator(".tabbar").getByRole("button", { name: /^Chat/ }).click();
  await page.locator(".chat-head, .chat-log").first().waitFor();
  await page.waitForTimeout(400);
  assert.equal(await dialogOf(page).count(), 0, "not in chat");
  await page.getByRole("button", { name: "Back", exact: true }).first().click();
  await page.locator("nav.tabbar").waitFor();
  await page.getByRole("button", { name: "Past events", exact: true }).click();
  await page.locator(".past-screen").waitFor();
  await page.waitForTimeout(400);
  assert.equal(await dialogOf(page).count(), 0, "not in the past list");
  assert.deepEqual(errors, []);
  await context.close();
});

test("with a browser prompt, the dialog Install button calls prompt() and the dialog goes once it is accepted", { timeout: 60_000 }, async () => {
  const token = await person();
  const context = await phone(360, 640, { token });
  const page = await context.newPage();
  const errors = watch(page);
  await signedIn(page);
  const dialog = dialogOf(page);
  await dialog.waitFor();
  await fireInstallPrompt(page, "accepted");
  const install = dialog.getByRole("button", { name: "Install", exact: true });
  await install.waitFor();
  await install.click();
  await page.waitForFunction(() => (window as unknown as { prompted?: number }).prompted === 1);
  await dialog.waitFor({ state: "detached" });
  assert.equal(await page.evaluate(() => localStorage.getItem("fn_installed")), "1");
  assert.equal(await prompted(page), 1);
  assert.deepEqual(errors, []);
  await context.close();
});

test("the Account row calls prompt() too, and reads Installed once accepted", { timeout: 60_000 }, async () => {
  const token = await person();
  const context = await phone(360, 640, { token });
  const page = await context.newPage();
  const errors = watch(page);
  await signedIn(page);
  await closeIn(page).click();
  await dialogOf(page).waitFor({ state: "detached" });

  await fireInstallPrompt(page);
  await openYouSection(page, "Account");
  const row = page.locator("button.install-row");
  await row.waitFor();
  assert.equal(await row.isDisabled(), false);
  assert.match(await row.innerText(), /Install app/);
  await row.click();
  await page.waitForFunction(() => (window as unknown as { prompted?: number }).prompted === 1);
  assert.equal(await page.locator(".sheet").count(), 0, "the native prompt replaces the steps");

  // The browser may offer the prompt again; accepting installs it.
  await fireInstallPrompt(page, "accepted");
  await row.click();
  await page.waitForFunction(() => (window as unknown as { prompted?: number }).prompted === 2);
  await page.waitForFunction(() => localStorage.getItem("fn_installed") === "1");
  await openYouSection(page, "Account");
  assert.equal(await page.locator("button.install-row").isDisabled(), true);
  assert.match(await page.locator("button.install-row").innerText(), /Installed/);
  assert.deepEqual(errors, []);
  await context.close();
});

test("iPhone Safari gets three numbered steps and an Install button", { timeout: 60_000 }, async () => {
  const token = await person();
  const context = await phone(360, 640, { token, userAgent: IOS_SAFARI });
  const page = await context.newPage();
  const errors = watch(page);
  await signedIn(page);
  const dialog = dialogOf(page);
  await dialog.waitFor();
  const steps = await dialog.locator(".guide-steps li").allInnerTexts();
  assert.equal(steps.length, 3);
  assert.match(steps[0], /Share/);
  assert.match(steps[1], /Add to Home Screen/);
  assert.match(steps[2], /Tap Add/);
  assert.equal(await dialog.getByRole("button", { name: "Install", exact: true }).count(), 1, "iOS Safari has an Install button that opens the guide");
  assert.equal(await dialog.getByRole("button", { name: "Copy link" }).count(), 0, "Safari is already the right browser");
  await assertFits(page, 360, 640);
  await shot(page, "ios-safari-w360.png");
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached" });
  assert.equal(await prompted(page), 0, "no prompt() was ever called");
  assert.deepEqual(errors, []);
  await context.close();
});

test("Android Firefox and Samsung Internet are told Chrome is best, with an Open in Chrome link", { timeout: 60_000 }, async () => {
  const errors: string[] = [];
  for (const [userAgent, menu] of [[ANDROID_FIREFOX, /Tap Install/], [ANDROID_SAMSUNG, /Add page to, then Home screen/]] as const) {
    const token = await person();
    const context = await phone(360, 640, { token, userAgent });
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(String(error)));
    await signedIn(page);
    const dialog = dialogOf(page);
    await dialog.waitFor();
    assert.match(await dialog.innerText(), /Chrome is the best way to install Spontaco/);
    assert.match(await dialog.locator(".guide-steps").innerText(), menu);
    const link = dialog.getByRole("link", { name: "Open in Chrome" });
    const fallback = encodeURIComponent(`${hangry.baseUrl}/`);
    const host = new URL(hangry.baseUrl).host;
    assert.equal(await link.getAttribute("href"), `intent://${host}/#Intent;scheme=http;package=com.android.chrome;S.browser_fallback_url=${fallback};end`);
    await dialog.getByRole("button", { name: "Copy link" }).waitFor();
    await assertFits(page, 360, 640);
    if (userAgent === ANDROID_FIREFOX) await shot(page, "android-firefox-w360.png");
    await context.close();
  }
  assert.deepEqual(errors, []);
});

test("Android Chrome without a prompt gets the menu steps", { timeout: 60_000 }, async () => {
  const token = await person();
  const context = await phone(360, 640, { token });
  const page = await context.newPage();
  const errors = watch(page);
  await signedIn(page);
  const dialog = dialogOf(page);
  await dialog.waitFor();
  assert.match(await dialog.innerText(), /Open the browser menu/);
  assert.match(await dialog.innerText(), /Install app or Add to Home screen/);
  assert.equal(await dialog.getByRole("link", { name: "Open in Chrome" }).count(), 0, "already in Chrome");
  assert.deepEqual(errors, []);
  await context.close();
});

test("installed (standalone): no install dialog, and the Account row reads Installed and is disabled", { timeout: 60_000 }, async () => {
  const token = await person();
  const context = await phone(360, 640, { token, standalone: true });
  const page = await context.newPage();
  const errors = watch(page);
  await signedIn(page);
  assert.equal(await page.evaluate(() => window.matchMedia("(display-mode: standalone)").matches), true);
  await page.waitForTimeout(900);
  assert.equal(await dialogOf(page).count(), 0, "the installed app does not ask to install itself");
  await fireInstallPrompt(page);
  await page.waitForTimeout(300);
  assert.equal(await dialogOf(page).count(), 0, "not even when the browser offers a prompt");

  await openYouSection(page, "Account");
  const row = page.locator("button.install-row");
  await row.waitFor();
  assert.equal(await row.isDisabled(), true);
  assert.match(await row.innerText(), /Installed/);
  await shot(page, "installed-w360.png");
  await row.click({ force: true }).catch(() => {});
  assert.equal(await page.locator(".sheet").count(), 0);
  assert.equal(await prompted(page), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test("at 1280: a desktop browser gets the same centred dialog with menu steps", { timeout: 60_000 }, async () => {
  const token = await person();
  const context = await hangry.browser.newContext({ viewport: { width: 1280, height: 800 }, userAgent: DESKTOP });
  await skipWhatsNew(context);
  await context.addInitScript((value) => {
    localStorage.removeItem("fn_no_install_modal");
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_install_later", String(Date.now()));
  }, token);
  const page = await context.newPage();
  const errors = watch(page);
  await signedIn(page);
  const dialog = dialogOf(page);
  await dialog.waitFor();
  const box = await dialog.boundingBox();
  assert.ok(box && box.width < 1280 && Math.abs(box.x + box.width / 2 - 640) <= 1, "a centred phone-width sheet");
  assert.match(await dialog.innerText(), /Install app or Add to Home screen/);
  await shot(page, "desktop-w1280.png");
  assert.deepEqual(errors, []);
  await context.close();
});
