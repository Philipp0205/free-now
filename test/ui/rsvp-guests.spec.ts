import fs from "node:fs";
import path from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { dismissPaymentReminder, UA, useHangry } from "./harness.js";
import { skipWhatsNew } from "./whats-new-seen.js";
import { testEmail } from "../http.js";

const hangry = useHangry({ tz: "UTC" });

/**
 * Screenshots the area a card covers. Closing a sheet repaints the page, and the 3s poll then repaints it once more
 * (it skips while a sheet is open and keeps the stale signature), so a screenshot bound to the card element can hit
 * the node just before it is replaced. A clip of the page does not hold on to a node.
 */
async function shootCardArea(page: Page, card: Locator, file: string) {
  const box = await card.boundingBox();
  expect(box).not.toBeNull();
  const scroll = await page.evaluate(() => ({ x: window.scrollX, y: window.scrollY }));
  await page.screenshot({
    path: file,
    animations: "disabled",
    fullPage: true,
    clip: { x: box!.x + scroll.x, y: box!.y + scroll.y, width: box!.width, height: box!.height },
  });
}

for (const kind of ["plan", "social"] as const) {
  test(`a host brings guests to their ${kind}`, async () => {
    const host = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Host" });
    await hangry.call("POST", "/api/circles", host.token, { name: "Friends" });
    const created = await hangry.call("POST", `/api/${kind}s`, host.token, { note: `Host ${kind}` });
    const context = await hangry.browser.newContext({ viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true, userAgent: UA });
    await skipWhatsNew(context);
    await context.addInitScript((token) => {
      localStorage.setItem("fn_token", token);
      localStorage.setItem("fn_installed", "1");
      localStorage.setItem("fn_install_later", String(Date.now()));
    }, host.token);
    const page = await context.newPage();
    try {
      await page.goto(hangry.baseUrl);
      await dismissPaymentReminder(page);
      const card = page.locator(`.card[data-${kind}="${created[kind].id}"]`);
      await card.getByRole("button", { name: "Show people joining" }).click();
      const details = page.getByRole("dialog", { name: "People joining" });
      await details.getByLabel("Bringing guests").selectOption("2");
      await expect(details.locator(".members-heading .members-count")).toHaveText("3 coming");
      await expect(details.getByLabel("Bringing guests")).toHaveValue("2");
      const dir = path.resolve("test/ui/screenshots/rsvp-guests");
      fs.mkdirSync(dir, { recursive: true });
      await details.screenshot({ path: path.join(dir, `host-${kind}-details.png`), animations: "disabled" });
      await page.keyboard.press("Escape");
      await expect(card.getByLabel("Host brings 2 guests")).toHaveText("+2");
      await expect(card.getByLabel("Host brings 2 guests")).toBeVisible();
      await expect(card.getByText("3 coming", { exact: true })).toHaveCount(0);
      await shootCardArea(page, card, path.join(dir, `host-${kind}-card.png`));
      await page.locator("#home-layout-compact").click();
      const row = page.locator(`.compact-row[data-${kind}="${created[kind].id}"]`);
      await expect(row.getByLabel("Host brings 2 guests")).toHaveText("+2");
      await expect(row.locator(".compact-more")).toHaveCount(0);
    } finally {
      await context.close();
    }
  });
}

test("a member brings guests, then switches to maybe", async () => {
  const host = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Host" });
  const { circle } = await hangry.call("POST", "/api/circles", host.token, { name: "Friends" });
  const member = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Alex", code: circle.inviteCode });
  const { plan } = await hangry.call("POST", "/api/plans", host.token, { note: "Dinner" });
  const context = await hangry.browser.newContext({ viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true, userAgent: UA });
  await skipWhatsNew(context);
  await context.addInitScript((token) => {
    localStorage.setItem("fn_token", token);
    localStorage.setItem("fn_installed", "1");
    localStorage.setItem("fn_install_later", String(Date.now()));
  }, member.token);
  const page = await context.newPage();
  try {
    await page.goto(hangry.baseUrl);
    await dismissPaymentReminder(page);
    const card = page.locator(`.card-plan[data-plan="${plan.id}"]`);
    await card.getByRole("button", { name: "Show people joining" }).click();
    const details = page.getByRole("dialog", { name: "People joining" });
    await expect(details.locator(".members-heading .members-count")).toHaveText("1 coming");
    await expect(details.getByLabel("Bringing guests")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(details).toBeHidden();
    await card.locator(".in-toggle").click();
    await expect(card.locator(".in-toggle.on")).toBeVisible();
    await card.getByRole("button", { name: "Show people joining" }).click();
    await details.getByLabel("Bringing guests").selectOption("2");
    await expect(details.locator(".members-heading .members-count")).toHaveText("4 coming");
    await expect(details.locator(".guest-row").filter({ hasText: "Alex · +2" })).toBeVisible();
    await expect(details.getByText("4 coming", { exact: true })).toHaveCount(1);
    const dir = path.resolve("test/ui/screenshots/rsvp-guests");
    fs.mkdirSync(dir, { recursive: true });
    await details.screenshot({ path: path.join(dir, "details.png"), animations: "disabled" });
    await page.keyboard.press("Escape");
    await expect(details).toBeHidden();
    await page.waitForTimeout(600);
    await expect(card.getByLabel("Alex brings 2 guests")).toBeVisible();
    await expect(card.getByText("4 coming", { exact: true })).toHaveCount(0);
    await card.screenshot({ path: path.join(dir, "card.png"), animations: "disabled" });
    await page.locator("#home-layout-compact").click();
    const row = page.locator(`.compact-row[data-plan="${plan.id}"]`);
    await expect(row.getByLabel("Alex brings 2 guests")).toHaveText("+2");
    await expect(row.locator(".compact-more")).toHaveCount(0);
    await row.click();
    await expect(details.locator(".members-heading .members-count")).toHaveText("4 coming");
    await details.locator(".maybe-toggle").click();
    await expect(details.getByLabel("Bringing guests")).toHaveCount(0);
    await expect(details.locator(".members-heading .members-count")).toHaveText("1 coming");
    await page.keyboard.press("Escape");
    await expect(details).toBeHidden();
    await expect(row.locator(".compact-more")).toHaveCount(0);
    await page.locator("#home-layout-cards").click();
    await expect(card.getByLabel("Alex brings 2 guests")).toHaveCount(0);
    await expect(card.getByText("4 coming", { exact: true })).toHaveCount(0);
  } finally {
    await context.close();
  }
});

for (const kind of ["plan", "social"] as const) {
  for (const scheme of ["light", "dark"] as const) {
    test(`${kind} shows each person's guests in ${scheme}`, async () => {
      const host = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Host" });
      const { circle } = await hangry.call("POST", "/api/circles", host.token, { name: "Friends" });
      const bea = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Bea", code: circle.inviteCode });
      const created = await hangry.call("POST", `/api/${kind}s`, host.token, { note: `Guests ${kind}` });
      const url = `/api/${kind}s/${created[kind].id}/reply`;
      await hangry.call("POST", url, host.token, { reply: "in", guests: 1 });
      await hangry.call("POST", url, bea.token, { reply: "in", guests: 2 });
      const context = await hangry.browser.newContext({
        viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true, userAgent: UA, colorScheme: scheme,
      });
      await skipWhatsNew(context);
      await context.addInitScript((token) => {
        localStorage.setItem("fn_token", token);
        localStorage.setItem("fn_installed", "1");
        localStorage.setItem("fn_install_later", String(Date.now()));
      }, host.token);
      const page = await context.newPage();
      try {
        await page.goto(hangry.baseUrl);
        await dismissPaymentReminder(page);
        const card = page.locator(`.card[data-${kind}="${created[kind].id}"]`);
        await expect(card.getByLabel("Host brings 1 guest")).toHaveText("+1");
        await expect(card.getByLabel("Bea brings 2 guests")).toHaveText("+2");
        await expect(card.locator(".avatar-more")).toHaveCount(0);
        const dir = path.resolve("test/ui/screenshots/rsvp-guests");
        fs.mkdirSync(dir, { recursive: true });
        await card.screenshot({ path: path.join(dir, `people-${kind}-${scheme}.png`), animations: "disabled" });
        await card.getByRole("button", { name: "Show people joining" }).click();
        const details = page.getByRole("dialog", { name: "People joining" });
        await expect(details.locator(".members-count")).toHaveText("5 coming");
        await expect(details.locator(".guest-row").filter({ hasText: "Host · +1 · host" })).toBeVisible();
        await expect(details.locator(".guest-row").filter({ hasText: "Bea · +2" })).toBeVisible();
        await page.keyboard.press("Escape");
        await page.locator("#home-layout-compact").click();
        const row = page.locator(`.compact-row[data-${kind}="${created[kind].id}"]`);
        await expect(row.getByLabel("Host brings 1 guest")).toBeVisible();
        await expect(row.getByLabel("Bea brings 2 guests")).toBeVisible();
        await expect(row.locator(".compact-more")).toHaveCount(0);
        const hostBadge = await row.getByLabel("Host brings 1 guest").boundingBox();
        const beaBadge = await row.getByLabel("Bea brings 2 guests").boundingBox();
        expect(hostBadge!.x + hostBadge!.width).toBeLessThanOrEqual(beaBadge!.x);
        await row.screenshot({ path: path.join(dir, `people-${kind}-${scheme}-compact.png`), animations: "disabled" });
      } finally {
        await context.close();
      }
    });
  }
}
