import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { skipWhatsNew } from "./whats-new-seen.js";
import { SIZES, UA, useHangry } from "./harness.js";
import { testEmail } from "../http.js";

// Tue 10 Nov 2026, 12:00 in Berlin. Server and browser share this clock.
const NOW = Date.parse("2026-11-10T11:00:00Z");
const SHOT_DIR = path.resolve("test/ui/screenshots/event-soft-delete");
const DAY = "2026-11-12";
const BODY = "It stays in the Events calendar as ended and is removed from calendars you added it to.";

const hangry = useHangry({ tz: "Europe/Berlin", now: () => NOW });

async function open(width: number, height: number, token: string, circleId: string): Promise<Page> {
  hangry.confirmEmails();
  const context = await hangry.browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, userAgent: UA });
  await skipWhatsNew(context);
  await context.route(/arcgisonline|tile\.openstreetmap|basemaps\.cartocdn|protomaps|\.pmtiles/, (route) => route.fulfill({ status: 204, body: "" }));
  const page = await context.newPage();
  await page.clock.setFixedTime(NOW);
  await page.goto(`${hangry.baseUrl}/robots.txt`);
  await page.evaluate(({ value, circle }) => {
    localStorage.clear();
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_circle", circle);
    localStorage.setItem("fn_installed", "1");
    localStorage.setItem("fn_install_later", String(Date.now()));
  }, { value: token, circle: circleId });
  await page.goto(hangry.baseUrl);
  const later = page.locator(".sheet button.btn.ghost", { hasText: "Not now" });
  if (await later.waitFor({ timeout: 1500 }).then(() => true).catch(() => false)) await later.click();
  return page;
}

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, name), animations: "disabled" });
}

/** The Events tab on Calendar with the plan's day picked. */
async function openDay(page: Page) {
  await page.locator(".tabbar").getByRole("button", { name: "Events", exact: true }).click();
  await page.locator(".cal-grid").waitFor({ timeout: 10_000 });
  await page.locator(`.cal-cell[data-day="${DAY}"] .cal-crowd`).first().waitFor({ timeout: 10_000 });
  await page.locator(`.cal-cell[data-day="${DAY}"]`).click();
}

for (const [width, height] of SIZES) {
  test(`at ${width}: an ended plan stays in the Events calendar marked Ended, with no actions, for the host and a member`, { timeout: 180_000 }, async () => {
    const alex = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Alex" });
    const circle = (await hangry.call("POST", "/api/circles", alex.token, { name: "Friends" })).circle;
    const bea = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Bea", code: circle.inviteCode });
    const note = `Picnic ${width}`;
    await hangry.call("POST", "/api/plans", alex.token, { note, date: DAY, time: "15:00" });

    const page = await open(width, height, alex.token, circle.id);
    try {
      await openDay(page);
      const row = page.locator(".cal-day .cal-event", { hasText: note });
      await row.waitFor();
      assert.doesNotMatch((await row.textContent()) || "", /Ended/);
      await row.click();
      const sheet = page.locator(".sheet[aria-label='People joining']");
      await sheet.waitFor();
      await sheet.getByRole("button", { name: "End plan", exact: true }).click();
      const confirm = page.locator(".sheet-confirm");
      await confirm.getByText(BODY, { exact: true }).waitFor();
      assert.equal(await confirm.getByText("Friends will no longer see it.").count(), 0);
      await shot(page, `confirm-${width}.png`);
      await confirm.getByRole("button", { name: "End", exact: true }).click();
      await sheet.waitFor({ state: "detached", timeout: 10_000 });

      const ended = page.locator(".cal-day .cal-event.ended", { hasText: note });
      await ended.waitFor({ timeout: 10_000 });
      assert.match((await ended.textContent()) || "", /Ended/);
      await shot(page, `host-day-${width}.png`);

      await ended.click();
      await sheet.waitFor();
      assert.match((await sheet.locator(".detail-when").first().textContent()) || "", /Ended/);
      assert.equal(await sheet.getByRole("button", { name: "End plan", exact: true }).count(), 0, "no End");
      assert.equal(await sheet.getByRole("button", { name: "Edit", exact: true }).count(), 0, "no Edit");
      assert.equal(await sheet.locator(".in-toggle").count(), 0, "no join toggle");
      assert.equal(await sheet.locator(".sheet-dock").count(), 0, "no dock");
      await shot(page, `host-detail-${width}.png`);
    } finally {
      await page.context().close();
    }

    const month = await hangry.call("GET", "/api/calendar-month?from=2026-11-01&to=2026-11-30", bea.token);
    assert.equal(typeof month.plans.find((plan: { note: string }) => plan.note === note).endedAt, "number");
    const other = await open(width, height, bea.token, circle.id);
    try {
      await openDay(other);
      const seen = other.locator(".cal-day .cal-event.ended", { hasText: note });
      await seen.waitFor({ timeout: 10_000 });
      assert.match((await seen.textContent()) || "", /Ended/);
      await shot(other, `member-day-${width}.png`);
    } finally {
      await other.context().close();
    }
  });
}
