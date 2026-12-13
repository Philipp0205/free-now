import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { skipWhatsNew } from "./whats-new-seen.js";
import { SIZES, UA, useHangry } from "./harness.js";
import { swipeTouch } from "./helpers/playwright.mjs";
import { testEmail } from "../http.js";

const SHOT_DIR = path.resolve("test/ui/screenshots/notif-swipe");

const hangry = useHangry();
const { call } = hangry;

type Person = { token: string };

async function browserPage(token: string, circleId: string, width: number, height: number, touch: boolean) {
  const context = await hangry.browser.newContext({
    viewport: { width, height },
    ...(touch ? { isMobile: true, hasTouch: true, userAgent: UA } : {}),
  });
  await skipWhatsNew(context);
  await context.addInitScript(([value, circle]) => {
    if (sessionStorage.getItem("ns2_seeded")) return;
    sessionStorage.setItem("ns2_seeded", "1");
    localStorage.setItem("fn_install_later", String(Date.now()));
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_circle", circle);
  }, [token, circleId]);
  await context.route("https://*.tile.openstreetmap.org/**", (route) => route.fulfill({ status: 204, body: "" }));
  return context.newPage();
}

async function seed(name: string, notes: string[]) {
  const finn = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Finn" });
  const circle = (await call("POST", "/api/circles", finn.token, { name })).circle;
  const uma: Person = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Uma", code: circle.inviteCode });
  for (const note of notes) await call("POST", `/api/plans?circle=${circle.id}`, finn.token, { note });
  return { finn: finn as Person, uma, circle: circle as { id: string } };
}

async function dismissInstall(page: Page) {
  const later = page.locator(".sheet button.btn.ghost", { hasText: "Not now" });
  if (await later.waitFor({ timeout: 1500 }).then(() => true).catch(() => false)) await later.click();
}

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  const size = page.viewportSize()!;
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}-${size.width}x${size.height}.png`) });
}

const bell = (page: Page) => page.locator(".screen-head .icon-btn[aria-label^='Alerts']");
const cards = (page: Page) => page.locator(".alert-card");
const cardOf = (page: Page, text: string) => page.locator(".alert-row", { hasText: text });

async function unreadOnServer(uma: Person, circleId: string): Promise<number> {
  const data = await call("GET", `/api/notifications?circle=${circleId}`, uma.token);
  return data.notifications.length;
}

/** A quick finger drag to the left across the row, the way a thumb dismisses it (the kit's helper). */
async function swipeLeft(page: Page, text: string) {
  await swipeTouch(page, cardOf(page, text).locator(".alert-card"), { dx: -90 });
}

for (const [width, height] of SIZES) {
  test(`at ${width}: alerts stay until opened, swiped away or read all, and a reload agrees`, { timeout: 120_000 }, async () => {
    const { uma, circle } = await seed(`Swipe ${width}`, ["Alpha plan", "Bravo plan", "Charlie plan"]);
    const page = await browserPage(uma.token, circle.id, width, height, true);
    try {
      await page.goto(hangry.baseUrl);
      await dismissInstall(page);
      await bell(page).locator(".badge").waitFor({ timeout: 10_000 });
      assert.equal(await bell(page).getAttribute("aria-label"), "Alerts, 3 unread");

      // Viewing and leaving Alerts reads nothing: all three come back, still unread.
      await bell(page).click();
      await cards(page).nth(2).waitFor();
      await shot(page, "1-three-unread");
      await bell(page).click();
      await cards(page).first().waitFor({ state: "detached" });
      await bell(page).click();
      await cards(page).nth(2).waitFor();
      assert.equal(await page.locator(".alert-card .unread").count(), 3);
      assert.equal(await bell(page).getAttribute("aria-label"), "Alerts, 3 unread");

      // Opening one opens its chat and reads only that one.
      await cardOf(page, "Bravo plan").locator(".alert-card").tap();
      await page.locator(".chat-screen").waitFor();
      await page.getByRole("button", { name: "Back", exact: true }).click();
      await page.locator(".screen-head .icon-btn[aria-label='Alerts, 2 unread']").waitFor({ timeout: 10_000 });
      assert.equal(await unreadOnServer(uma, circle.id), 2);
      // Back from a chat opened in Alerts lands on Alerts again. Leave it and come back, as before.
      await page.locator(".alert-card").first().waitFor();
      await bell(page).click();
      await cards(page).first().waitFor({ state: "detached" });
      await bell(page).click();
      await cards(page).nth(1).waitFor();
      assert.equal(await cards(page).count(), 2);
      assert.equal(await page.locator(".alert-card", { hasText: "Bravo plan" }).count(), 0);

      // Opening a chat changes the chat summary, so the next 3s poll repaints the list once. A repaint in the
      // middle of a drag replaces the row and drops that swipe, so let that poll land before swiping.
      await page.waitForTimeout(3500);
      await cards(page).nth(1).waitFor();
      // The Show earlier row makes the page taller, so scroll to the end to keep the row above the tab bar.
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));

      // Swiping left removes one at once, and it stays gone after a reload.
      await swipeLeft(page, "Alpha plan");
      await cardOf(page, "Alpha plan").waitFor({ state: "detached", timeout: 5000 });
      assert.equal(await cards(page).count(), 1);
      await page.locator(".screen-head .icon-btn[aria-label='Alerts, 1 unread']").waitFor();
      await shot(page, "2-after-swipe");
      assert.equal(await unreadOnServer(uma, circle.id), 1);
      await page.reload();
      await dismissInstall(page);
      assert.equal(await bell(page).getAttribute("aria-label"), "Alerts, 1 unread");
      await bell(page).click();
      await cards(page).first().waitFor();
      assert.equal(await cards(page).count(), 1);
      assert.ok((await cards(page).first().innerText()).includes("Charlie plan"));
    } finally {
      await page.context().close();
    }
  });
}

test("on desktop the Dismiss button works with Tab and Enter or Space, and Mark all as read keeps the rows", { timeout: 120_000 }, async () => {
  const { finn, uma, circle } = await seed("Keys", ["Alpha plan", "Bravo plan"]);
  const page = await browserPage(uma.token, circle.id, 1280, 800, false);
  try {
    await page.goto(hangry.baseUrl);
    await dismissInstall(page);
    await bell(page).locator(".badge").waitFor({ timeout: 10_000 });
    await bell(page).click();
    await cards(page).nth(1).waitFor();
    assert.equal(await page.locator(".alert-dismiss").first().getAttribute("aria-label"), "Dismiss alert");

    // Tab from the row lands on its own Dismiss button. Enter dismisses it and does not open the alert.
    await cardOf(page, "Alpha plan").locator(".alert-card").focus();
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "Dismiss alert");
    await shot(page, "3-dismiss-focused");
    await page.keyboard.press("Enter");
    await cardOf(page, "Alpha plan").waitFor({ state: "detached" });
    assert.equal(await cards(page).count(), 1);
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "Dismiss alert");
    await page.locator("h1.screen-title", { hasText: /^Alerts$/ }).waitFor();
    await page.locator(".screen-head .icon-btn[aria-label='Alerts, 1 unread']").waitFor({ timeout: 10_000 });
    assert.equal(await unreadOnServer(uma, circle.id), 1);

    // Space works too.
    await call("POST", `/api/plans?circle=${circle.id}`, finn.token, { note: "Delta plan" });
    await cardOf(page, "Delta plan").waitFor({ timeout: 10_000 });
    await cardOf(page, "Delta plan").locator(".alert-card").focus();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Space");
    await cardOf(page, "Delta plan").waitFor({ state: "detached" });
    await page.locator("h1.screen-title", { hasText: /^Alerts$/ }).waitFor();

    // Mark all as read clears the badge and keeps the remaining row on screen.
    await page.locator(".mark-all-read").click();
    await bell(page).locator(".badge").waitFor({ state: "detached", timeout: 10_000 });
    assert.equal(await cards(page).count(), 1);
    assert.equal(await page.locator(".alert-card .unread").count(), 0);
    assert.equal(await unreadOnServer(uma, circle.id), 0);
    await shot(page, "4-mark-all-keeps-rows");
  } finally {
    await page.context().close();
  }
});
