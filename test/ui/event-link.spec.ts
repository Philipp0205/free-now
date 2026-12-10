import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { skipWhatsNew } from "./whats-new-seen.js";
import { openPlanSheet } from "./plan-sheet.js";
import { UA, dismissPaymentReminder, useHangry } from "./harness.js";
import { testEmail } from "../http.js";

// Fake people only. Screenshots go to test/ui/screenshots/event-link (gitignored).
const SHOT_DIR = path.resolve("test/ui/screenshots/event-link");
const hangry = useHangry({ tz: "UTC" });
const { call } = hangry;
const SIZES = [
  { width: 320, height: 568 },
  { width: 412, height: 915 },
] as const;
const FRIENDLY = "That link doesn't look right. Use a web address like https://example.com";

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

function daysAhead(days: number): string {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** Hana hosts a circle, Sam is a guest in it. */
async function seed() {
  const host = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Hana" });
  const { circle } = await call("POST", "/api/circles", host.token, { name: "Links" });
  const guest = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Sam", code: circle.inviteCode });
  hangry.confirmEmails();
  return { host, guest, circle };
}

async function open(size: (typeof SIZES)[number], token: string, circleId: string): Promise<Page> {
  const context = await hangry.browser.newContext({ viewport: size, isMobile: true, hasTouch: true, userAgent: UA });
  await skipWhatsNew(context);
  await context.addInitScript(([value, circle]) => {
    localStorage.setItem("fn_install_later", String(Date.now()));
    localStorage.setItem("fn_installed", "1");
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_circle", circle);
  }, [token, circleId]);
  await context.route(/arcgisonline|tile\.openstreetmap|basemaps\.cartocdn|protomaps|\.pmtiles/, (route) => route.fulfill({ status: 204, body: "" }));
  const page = await context.newPage();
  await page.goto(hangry.baseUrl);
  await page.getByRole("heading", { name: "Now", exact: true, level: 1 }).waitFor();
  await dismissPaymentReminder(page);
  return page;
}

/** Opens the Details sheet of the plan card called `note`. */
async function openDetails(page: Page, note: string) {
  await page.locator(".card-plan").getByRole("heading", { name: note }).click();
  await page.getByRole("dialog", { name: "Details" }).waitFor();
}

async function closeDetails(page: Page) {
  await page.getByRole("dialog", { name: "Details" }).locator(".sheet-close").click();
  await page.getByRole("dialog", { name: "Details" }).waitFor({ state: "detached" });
}

async function openEdit(page: Page) {
  await page.locator(".card-plan").getByRole("button", { name: /^More for / }).click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await page.locator("#admin-link").waitFor();
}

async function saveEdit(page: Page) {
  await page.locator(".sheet-dock").getByRole("button", { name: "Save" }).click();
}

test("a host adds a link, guests tap it in the details, Edit changes and removes it", { timeout: 180_000 }, async () => {
  for (const size of SIZES) {
    const { host, guest, circle } = await seed();
    const page = await open(size, host.token, circle.id);
    const guestPage = await open(size, guest.token, circle.id);
    const note = `Film ${size.width}`;
    try {
      await openPlanSheet(page);
      const field = page.locator("#sheet-link");
      assert.equal(await field.getAttribute("type"), "url");
      assert.equal(await field.getAttribute("inputmode"), "url");
      assert.equal(await field.getAttribute("maxlength"), "500");
      assert.equal(await field.getAttribute("placeholder"), "Tickets, menu, trailer…");
      assert.equal(await page.locator("#sheet-link").count(), 1);
      await page.locator("#sheet-note").fill(note);
      await page.locator("#plan-date").fill(daysAhead(3));
      await field.fill("example.com/tickets");
      await shot(page, `add-sheet-${size.width}`);
      const created = page.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith("/api/plans"));
      await page.locator(".sheet-dock").getByRole("button", { name: "Add plan" }).click();
      const response = await created;
      assert.equal(response.request().postDataJSON().link, "example.com/tickets");
      assert.equal((await response.json()).plan.link, "https://example.com/tickets");
      await page.locator(".card-plan", { hasText: note }).waitFor();
      assert.equal(await page.locator(".card-plan a[href='https://example.com/tickets']").count(), 0, "details only, not on the card");

      await openDetails(page, note);
      const link = page.locator(".sheet .detail-link");
      assert.equal(await link.getAttribute("href"), "https://example.com/tickets");
      assert.equal(await link.getAttribute("target"), "_blank");
      assert.equal(await link.getAttribute("rel"), "noopener noreferrer");
      assert.equal((await link.textContent()) ?? "", "example.com/tickets");
      await shot(page, `details-host-${size.width}`);
      await closeDetails(page);

      await guestPage.reload();
      await guestPage.locator(".card-plan", { hasText: note }).waitFor();
      await openDetails(guestPage, note);
      const seen = guestPage.locator(".sheet .detail-link");
      assert.equal(await seen.getAttribute("href"), "https://example.com/tickets");
      assert.equal(await seen.getAttribute("target"), "_blank");
      await shot(guestPage, `details-guest-${size.width}`);

      await openEdit(page);
      assert.equal(await page.locator("#admin-link").inputValue(), "https://example.com/tickets");
      await page.locator("#admin-link").fill("https://www.example.org/");
      await saveEdit(page);
      await page.locator("#admin-link").waitFor({ state: "detached" });
      await openDetails(page, note);
      assert.equal(await page.locator(".sheet .detail-link").getAttribute("href"), "https://www.example.org/");
      assert.equal(await page.locator(".sheet .detail-link").textContent(), "example.org");
      await closeDetails(page);

      await openEdit(page);
      await page.locator("#admin-link").fill("");
      await saveEdit(page);
      await page.locator("#admin-link").waitFor({ state: "detached" });
      await openDetails(page, note);
      assert.equal(await page.locator(".sheet .detail-link").count(), 0);
      await shot(page, `details-removed-${size.width}`);
    } finally {
      await page.context().close();
      await guestPage.context().close();
    }
  }
});

test("a javascript: link is refused and the sheet shows the server error", { timeout: 120_000 }, async () => {
  const { host, circle } = await seed();
  const page = await open(SIZES[0], host.token, circle.id);
  try {
    await openPlanSheet(page);
    await page.locator("#sheet-note").fill("Bad link");
    await page.locator("#plan-date").fill(daysAhead(3));
    await page.locator("#sheet-link").fill("javascript:alert(1)");
    await page.locator(".sheet-dock").getByRole("button", { name: "Add plan" }).click();
    await page.getByText(FRIENDLY).first().waitFor();
    assert.equal(await page.locator("#sheet-link").inputValue(), "javascript:alert(1)", "the typed value is kept");
    await shot(page, "rejected-add");
    const plans = (await call("GET", "/api/plans", host.token)).plans;
    assert.equal(plans.length, 0, "nothing was created");

    await page.locator("#sheet-link").fill("example.com/ok");
    await page.locator(".sheet-dock").getByRole("button", { name: "Add plan" }).click();
    await page.locator(".card-plan", { hasText: "Bad link" }).waitFor();
    await openEdit(page);
    await page.locator("#admin-link").fill("JAVASCRIPT:alert(1)");
    await saveEdit(page);
    await page.getByText(FRIENDLY).first().waitFor();
    assert.equal(await page.locator("#admin-link").count(), 1, "the Edit sheet stays open");
    await shot(page, "rejected-edit");
    const kept = (await call("GET", "/api/plans", host.token)).plans[0];
    assert.equal(kept.link, "https://example.com/ok");
  } finally {
    await page.context().close();
  }
});
