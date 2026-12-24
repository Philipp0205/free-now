import assert from "node:assert/strict";
import path from "node:path";
import { test } from "@playwright/test";
import type { Locator, Page } from "playwright-core";
import { SIZES, UA, useHangry, testEmail } from "./harness.js";
import { skipWhatsNew } from "./whats-new-seen.js";

const hangry = useHangry();
const SHOT_DIR = path.resolve("test/ui/screenshots/circle-pay-rows");
const LINK = "https://paypal.me/beafriend";
const WERO = "bea.wero@example.com";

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

const circleTab = (page: Page) => page.locator("nav.tabbar").getByRole("button", { name: "Circle", exact: true }).click();
const settle = (page: Page) => page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().endTime !== Infinity).map((animation) => animation.finished.catch(() => {}))));
const shot = (page: Page, name: string, width: number, height: number) =>
  page.screenshot({ path: path.join(SHOT_DIR, `${name}-${width}x${height}.png`) });

type Box = { x: number; y: number; width: number; height: number };
const boxOf = async (locator: Locator): Promise<Box> => {
  const box = await locator.boundingBox();
  assert.ok(box, "element has a box");
  return box;
};

/** A list row has no payment rows, only a pay icon that opens a menu with both methods. */
async function assertPayMenu(page: Page, row: Locator) {
  assert.equal(await row.locator(".paypal-entry, .wero-entry").count(), 0, "no payment rows in the list");
  const icon = row.getByRole("button", { name: "Pay Bea" });
  assert.equal(await icon.getAttribute("aria-haspopup"), "menu");
  await icon.click();
  const items = page.locator(".pay-menu [role=menuitem]");
  assert.equal(await items.count(), 2);
  assert.match((await items.nth(0).textContent()) ?? "", /PayPal.*paypal\.me\/beafriend/);
  assert.match((await items.nth(1).textContent()) ?? "", new RegExp(`Wero.*${WERO}`));
  await page.keyboard.press("Escape");
  await page.locator(".pay-menu").waitFor({ state: "detached" });
}


test("the member sheet and lists show a pay icon with a menu, and no payment rows", async () => {
  const phil = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Philipp" });
  const circle = (await hangry.call("POST", "/api/circles", phil.token, { name: "Tennis" })).circle;
  const bea = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Bea", code: circle.inviteCode });
  await hangry.call("PATCH", "/api/me", bea.token, { paymentUrl: LINK, weroEmail: WERO });
  await hangry.call("POST", "/api/socials", bea.token, { note: "Coffee" });

  for (const [width, height] of SIZES) {
    const { context, page } = await phone(phil.token, width, height);
    try {
      await circleTab(page);
      const row = page.locator(".member-row", { hasText: "Bea" });
      await assertPayMenu(page, row);
      // Philipp never sees a pay icon for himself.
      assert.equal(await page.locator(".member-row", { hasText: "Philipp" }).getByRole("button", { name: /^Pay / }).count(), 0);
      await row.scrollIntoViewIfNeeded();
      await page.evaluate(() => window.scrollBy(0, 120));
      await settle(page);
      await shot(page, "list", width, height);

      await row.getByRole("button", { name: "Details for Bea" }).click();
      const sheet = page.locator(".sheet[aria-label='Bea']");
      // The member sheet has no payment rows either, only the pay icon beside the name, which opens the same menu.
      await sheet.locator(".member-sheet-title h2", { hasText: "Bea" }).waitFor();
      assert.equal(await sheet.locator(".paypal-entry, .wero-entry").count(), 0, "no payment rows on the member sheet");
      assert.equal(await sheet.getByRole("button", { name: "Message" }).count(), 1, "Message stays on the sheet");
      await settle(page);
      await assertPayMenu(page, sheet.locator(".member-sheet-title"));
      const title = await boxOf(sheet.locator(".member-sheet-title"));
      const icon = await boxOf(sheet.locator(".member-sheet-title").getByRole("button", { name: "Pay Bea" }));
      assert.ok(icon.height >= 44 && icon.width >= 44, `sheet pay icon is 44px at ${width}`);
      assert.ok(icon.x + icon.width <= title.x + title.width + 1, `sheet pay icon stays inside the sheet at ${width}`);
      await sheet.locator(".member-sheet-title").getByRole("button", { name: "Pay Bea" }).click();
      await page.locator(".pay-menu").getByRole("menuitem", { name: /Wero/ }).click();
      await page.locator(".toast", { hasText: "Copied" }).waitFor();
      assert.equal(await page.evaluate(() => navigator.clipboard.readText()), WERO);
      await page.locator(".toast").waitFor({ state: "detached" });
      await settle(page);
      await shot(page, "sheet", width, height);
      await page.keyboard.press("Escape");
      await sheet.waitFor({ state: "detached" });

      await page.locator("nav.tabbar").getByRole("button", { name: "Now", exact: true }).click();
      const card = page.locator(".card-now, .card-plan").filter({ hasText: "Coffee" });
      await card.getByRole("button", { name: "Show people joining" }).click();
      const guest = page.getByRole("dialog", { name: "People joining" }).locator(".guest-row", { hasText: "Bea" });
      await guest.getByRole("button", { name: "Pay Bea" }).waitFor();
      await page.locator(".toast").waitFor({ state: "detached" }).catch(() => {});
      await guest.scrollIntoViewIfNeeded();
      await settle(page);
      await assertPayMenu(page, guest);
      await shot(page, "event-details", width, height);
    } finally {
      await context.close();
    }
  }
});

test("the switch-circle menu lists only circles, and New circle and Join with link stay on the Circle tab", async () => {
  const dana = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Dana" });
  await hangry.call("POST", "/api/circles", dana.token, { name: "Tennis" });
  await hangry.call("POST", "/api/circles", dana.token, { name: "Climbing" });

  const { context, page } = await phone(dana.token, 360, 640);
  try {
    await circleTab(page);
    await page.getByRole("button", { name: "Switch circle" }).click();
    const menu = page.locator(".circle-menu");
    await menu.waitFor();
    await settle(page);
    const labels = (await menu.getByRole("button").allInnerTexts()).map((text) => text.trim()).sort();
    assert.deepEqual(labels, ["Climbing", "Tennis"]);
    assert.equal(await menu.getByRole("button", { name: "Join with link" }).count(), 0);
    assert.equal(await menu.getByRole("button", { name: "New circle" }).count(), 0);
    await shot(page, "switch-menu", 360, 640);
    await page.getByRole("button", { name: "Switch circle" }).click();
    await menu.waitFor({ state: "detached" });

    // Both actions are still on the Circle tab and open their sheets.
    await page.getByRole("button", { name: "New circle", exact: true }).click();
    await page.getByRole("dialog", { name: "New circle" }).waitFor();
    await page.locator("#new-circle-name").waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("dialog", { name: "New circle" }).waitFor({ state: "detached" });

    await page.getByRole("button", { name: "Join with link", exact: true }).click();
    await page.locator("#invite-code").waitFor();
    await shot(page, "join-sheet", 360, 640);
  } finally {
    await context.close();
  }
});
