import assert from "node:assert/strict";
import path from "node:path";
import { test } from "@playwright/test";
import type { Locator, Page } from "playwright-core";
import { UA, useHangry, testEmail } from "./harness.js";
import { skipWhatsNew } from "./whats-new-seen.js";

const hangry = useHangry();
const SHOT_DIR = path.resolve("test/ui/screenshots/compact-rows");
const LINK = "https://paypal.me/beafriend";
const WERO = "wes.wero@example.com";
const BOTH_LINK = "https://paypal.me/bofriend";
const BOTH_WERO = "bo.wero@example.com";
const LONG_NAME = "Alexandra Maximiliana Lo";
const LONG_STATUS = "Long weekend at the lake with the whole family and cousins";

async function phone(token: string, width: number, height: number) {
  const context = await hangry.browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, userAgent: UA });
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: hangry.baseUrl });
  await skipWhatsNew(context);
  await context.addInitScript((value) => {
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_installed", "1");
    localStorage.setItem("fn_install_later", String(Date.now()));
  }, token);
  const page = await context.newPage();
  await page.goto(hangry.baseUrl);
  await page.locator("nav.tabbar").waitFor();
  const later = page.locator(".sheet button.btn.ghost", { hasText: "Not now" });
  if (await later.waitFor({ timeout: 1500 }).then(() => true).catch(() => false)) await later.click();
  return { context, page };
}

async function seed() {
  const host = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Hanna" });
  const circle = (await hangry.call("POST", "/api/circles", host.token, { name: "Tennis" })).circle;
  const join = async (name: string, patch: Record<string, string> = {}) => {
    const user = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name, code: circle.inviteCode });
    if (Object.keys(patch).length) await hangry.call("PATCH", "/api/me", user.token, patch);
    return user;
  };
  const guests = [
    await join("Bea", { paymentUrl: LINK }),
    await join("Wes", { weroEmail: WERO }),
    await join("Bo", { paymentUrl: BOTH_LINK, weroEmail: BOTH_WERO }),
    await join("Nia"),
    await join(LONG_NAME, { paymentUrl: "https://paypal.me/longname", weroEmail: "long@example.com" }),
  ];
  await hangry.call("PUT", "/api/me/status", guests[4].token, { type: "away", text: LONG_STATUS });
  const social = await hangry.call("POST", "/api/socials", host.token, { note: "Coffee" });
  for (const guest of guests) await hangry.call("POST", `/api/socials/${social.social.id}/reply`, guest.token, { reply: "in" });
  return { host };
}

const settle = (page: Page) => page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().endTime !== Infinity).map((animation) => animation.finished.catch(() => {}))));

/** Every row has the same height and its text cannot wrap onto a second line. */
async function assertOneLine(rows: Locator, textSelector: string, label: string) {
  const heights = await rows.evaluateAll((nodes) => nodes.map((node) => Math.round(node.getBoundingClientRect().height * 10) / 10));
  assert.ok(heights.length >= 5, `${label}: rows found`);
  for (const height of heights) {
    assert.ok(height >= 44, `${label}: row is at least 44px, got ${height}`);
    assert.ok(Math.abs(height - heights[0]) <= 1, `${label}: same row height, ${heights.join(", ")}`);
  }
  const texts = await rows.locator(textSelector).evaluateAll((nodes) => nodes.map((node) => {
    const style = getComputedStyle(node);
    return { white: style.whiteSpace, over: style.overflow, height: node.getBoundingClientRect().height };
  }));
  for (const text of texts) {
    assert.equal(text.white, "nowrap", `${label}: text does not wrap`);
    assert.equal(text.over, "hidden", `${label}: text is cut with an ellipsis`);
    assert.ok(text.height <= 26, `${label}: text is one line, ${text.height}px`);
  }
}

async function assertTapSize(button: Locator, label: string) {
  const box = await button.boundingBox();
  assert.ok(box && box.width >= 44 && box.height >= 44, `${label}: 44px tap target, got ${box?.width}x${box?.height}`);
}

test("people sheet list: one line per row, pay icons and menu", async () => {
  const { host } = await seed();
  for (const [width, height] of [[320, 568], [412, 915]]) {
    const { context, page } = await phone(host.token, width, height);
    try {
      const card = page.locator(".card-now, .card-plan").filter({ hasText: "Coffee" });
      await card.getByRole("button", { name: "Show people joining" }).click();
      const details = page.getByRole("dialog", { name: "People joining" });
      const rows = details.locator(".guest-row");
      await rows.nth(5).waitFor();
      await settle(page);
      assert.equal(await details.locator(".wero-entry, .paypal-entry").count(), 0, "no payment rows in the list");
      await assertOneLine(rows, ".guest-line", `details @${width}`);
      assert.match((await rows.filter({ hasText: LONG_NAME }).locator(".guest-line").textContent()) ?? "", /is in · .*Away/);
      await rows.filter({ hasText: LONG_NAME }).scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(SHOT_DIR, `details-${width}x${height}.png`) });

      const bea = rows.filter({ hasText: "Bea" }).getByRole("link", { name: "Pay Bea" });
      assert.equal(await bea.getAttribute("href"), LINK);
      assert.equal(await bea.getAttribute("target"), "_blank");
      assert.match((await bea.getAttribute("rel")) ?? "", /noopener/);
      assert.equal(await bea.getAttribute("title"), "Pay Bea");
      await assertTapSize(bea, "pay link");

      const wes = rows.filter({ hasText: "Wes" }).getByRole("button", { name: "Pay Wes" });
      await assertTapSize(wes, "pay copy");
      await wes.click();
      await page.locator(".toast", { hasText: "Copied" }).waitFor();
      assert.equal(await page.evaluate(() => navigator.clipboard.readText()), WERO);

      assert.equal(await rows.filter({ hasText: "Nia" }).getByRole("button", { name: /^Pay / }).count(), 0);
      assert.equal(await rows.filter({ hasText: "host" }).getByRole("button", { name: /^Pay / }).count(), 0);

      await page.locator(".toast").waitFor({ state: "detached" });
      const bo = rows.filter({ hasText: "Bo " }).getByRole("button", { name: "Pay Bo" });
      assert.equal(await bo.getAttribute("aria-haspopup"), "menu");
      assert.equal(await bo.getAttribute("aria-expanded"), "false");
      await bo.click();
      const menu = page.locator(".pay-menu");
      assert.equal(await bo.getAttribute("aria-expanded"), "true");
      const items = menu.getByRole("menuitem");
      assert.equal(await items.count(), 2);
      assert.match((await items.nth(0).textContent()) ?? "", /PayPal\s*paypal\.me\/bofriend/);
      assert.match((await items.nth(1).textContent()) ?? "", new RegExp(`Wero\\s*${BOTH_WERO}`));
      assert.equal(await items.nth(0).getAttribute("href"), BOTH_LINK);
      assert.equal(await items.nth(0).getAttribute("target"), "_blank");
      const box = await menu.boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= width, "menu stays inside the viewport");
      await page.screenshot({ path: path.join(SHOT_DIR, `menu-${width}x${height}.png`) });
      await page.keyboard.press("Escape");
      await menu.waitFor({ state: "detached" });
      await details.waitFor();
      assert.equal(await bo.getAttribute("aria-expanded"), "false");

      await bo.click();
      await items.nth(1).click();
      await menu.waitFor({ state: "detached" });
      await page.locator(".toast", { hasText: "Copied" }).waitFor();
      assert.equal(await page.evaluate(() => navigator.clipboard.readText()), BOTH_WERO);
      await page.locator(".toast").waitFor({ state: "detached" });

      await bo.click();
      await menu.waitFor();
      await details.locator("h3.members-title").first().click();
      await menu.waitFor({ state: "detached" });
    } finally {
      await context.close();
    }
  }
});

test("the remove icon asks first and removes the guest", async () => {
  const { host } = await seed();
  const { context, page } = await phone(host.token, 360, 640);
  try {
    await page.locator(".card-now, .card-plan").filter({ hasText: "Coffee" }).getByRole("button", { name: "Show people joining" }).click();
    const details = page.getByRole("dialog", { name: "People joining" });
    const remove = details.getByRole("button", { name: "Remove Nia" });
    await remove.waitFor();
    assert.equal(await remove.getAttribute("title"), "Remove Nia");
    assert.equal(await remove.textContent(), "");
    await assertTapSize(remove, "remove icon");
    assert.equal(await details.getByRole("button", { name: /^Remove Hanna/ }).count(), 0, "not for yourself");
    await remove.click();
    await page.getByText("Remove Nia?").waitFor();
    await page.locator(".sheet-confirm").getByRole("button", { name: "Remove", exact: true }).click();
    await details.getByRole("button", { name: "Remove Nia" }).waitFor({ state: "detached" });
    assert.equal(await details.locator(".guest-row", { hasText: "Nia" }).count(), 0);
  } finally {
    await context.close();
  }
});

test("circle member list: one line per member and a pay icon", async () => {
  const { host } = await seed();
  for (const [width, height] of [[320, 568], [412, 915]]) {
    const { context, page } = await phone(host.token, width, height);
    try {
      await page.locator("nav.tabbar").getByRole("button", { name: "Circle", exact: true }).click();
      const rows = page.locator(".member-row");
      await rows.nth(5).waitFor();
      await settle(page);
      assert.equal(await rows.locator(".wero-entry, .paypal-entry").count(), 0);
      await assertOneLine(rows, ".member-open h3", `circle @${width}`);
      await rows.filter({ hasText: LONG_NAME }).scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(SHOT_DIR, `circle-${width}x${height}.png`) });
      const bea = rows.filter({ hasText: "Bea" }).getByRole("link", { name: "Pay Bea" });
      assert.equal(await bea.getAttribute("href"), LINK);
      await assertTapSize(bea, "circle pay link");
      await rows.filter({ hasText: "Wes" }).getByRole("button", { name: "Pay Wes" }).click();
      await page.locator(".toast", { hasText: "Copied" }).waitFor();
      assert.equal(await page.evaluate(() => navigator.clipboard.readText()), WERO);
      await page.locator(".toast").waitFor({ state: "detached" });
      await rows.filter({ hasText: "Bo " }).getByRole("button", { name: "Pay Bo" }).click();
      assert.equal(await page.locator(".pay-menu").getByRole("menuitem").count(), 2);
      await page.keyboard.press("Escape");
      await page.locator(".pay-menu").waitFor({ state: "detached" });
      assert.equal(await rows.filter({ hasText: "Nia" }).getByRole("button", { name: /^Pay / }).count(), 0);
    } finally {
      await context.close();
    }
  }
});
