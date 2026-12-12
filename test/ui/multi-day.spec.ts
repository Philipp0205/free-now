import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { skipWhatsNew } from "./whats-new-seen.js";
import { goToPlanStep, openPlanSheet, submitPlan } from "./plan-sheet.js";
import { SIZES, UA, dismissPaymentReminder, useHangry } from "./harness.js";
import { testEmail } from "../http.js";

// Thu 3 Dec 2026, 12:00 in Berlin (UTC+1). The clock moves to Saturday below. Fake people only.
const THURSDAY = Date.parse("2026-12-03T11:00:00Z");
const SATURDAY = Date.parse("2026-12-05T11:00:00Z");
const MONDAY = Date.parse("2026-12-07T11:00:00Z");
const SHOT_DIR = path.resolve("test/ui/screenshots/multi-day");
let clock = THURSDAY;

const hangry = useHangry({ tz: "Europe/Berlin", now: () => clock });
const { call } = hangry;

async function phone(width: number, height: number, token: string, circleId: string): Promise<Page> {
  hangry.confirmEmails();
  const context = await hangry.browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, userAgent: UA });
  await skipWhatsNew(context);
  await context.addInitScript(([value, circle, later]) => {
    localStorage.setItem("fn_install_later", later);
    localStorage.setItem("fn_installed", "1");
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_circle", circle);
  }, [token, circleId, String(clock)]);
  await context.route(/arcgisonline|tile\.openstreetmap|basemaps\.cartocdn|protomaps|\.pmtiles/, (route) => route.fulfill({ status: 204, body: "" }));
  const page = await context.newPage();
  await page.clock.setFixedTime(clock);
  await page.goto(hangry.baseUrl);
  await page.getByRole("heading", { name: "Now", exact: true, level: 1 }).waitFor();
  await dismissPaymentReminder(page);
  return page;
}

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}-w${page.viewportSize()!.width}.png`) });
}

async function signUp(name: string) {
  clock = THURSDAY;
  const host = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name });
  const { circle } = await call("POST", "/api/circles", host.token, { name: `Trips ${name}` });
  return { host, circle };
}

test("the end date input sits next to End time and fits every phone", { timeout: 120_000 }, async () => {
  const { host, circle } = await signUp("Dana");
  for (const [width, height] of SIZES) {
    const page = await phone(width, height, host.token, circle.id);
    try {
      await openPlanSheet(page);
      const sheet = page.locator("form.sheet");
      await goToPlanStep(page, 2);
      await sheet.locator("#plan-date").fill("2026-12-04");
      await goToPlanStep(page, 3);
      const date = sheet.getByLabel("End date", { exact: true });
      await date.scrollIntoViewIfNeeded();
      assert.equal(await date.inputValue(), "2026-12-04", "defaults to the start date");
      assert.equal(await date.getAttribute("min"), "2026-12-04");
      assert.equal(await date.getAttribute("max"), "2027-01-03", "30 days after the start");
      assert.equal(await date.getAttribute("id"), "free-end-date");
      const box = await date.boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= width + 1 && box.height >= 44, `the input fits ${width}`);
      // Moving the start past an end date moves the end date along.
      await date.fill("2026-12-06");
      await goToPlanStep(page, 2);
      await sheet.locator("#plan-date").fill("2026-12-10");
      await goToPlanStep(page, 3);
      assert.equal(await sheet.getByLabel("End date", { exact: true }).inputValue(), "2026-12-10");
      await goToPlanStep(page, 2);
      await sheet.locator("#plan-date").fill("2026-12-04");
      await goToPlanStep(page, 3);
      await sheet.getByLabel("End date", { exact: true }).fill("2026-12-06");
      await sheet.getByLabel("End time", { exact: true }).scrollIntoViewIfNeeded();
      await shot(page, "create-end-date");
    } finally {
      await page.context().close();
    }
  }
});

test("a plan made for Fri to Sun shows its range on the card, details and compact row, and Edit can change or clear it", { timeout: 240_000 }, async () => {
  const { host, circle } = await signUp("Lena");
  const page = await phone(360, 640, host.token, circle.id);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  try {
    await openPlanSheet(page);
    const sheet = page.locator("form.sheet");
    await sheet.locator("#sheet-note").fill("Cabin weekend");
    await goToPlanStep(page, 2);
    await sheet.locator("#plan-date").fill("2026-12-04");
    await goToPlanStep(page, 3);
    await sheet.getByLabel("End date", { exact: true }).fill("2026-12-06");

    // A timed plan on several days needs an end time.
    await goToPlanStep(page, 2);
    await sheet.locator("#plan-time").fill("19:00");
    await submitPlan(page);
    await sheet.getByText("Add an end time to end on another day.").waitFor();
    await shot(page, "create-needs-end-time");
    await goToPlanStep(page, 2);
    await sheet.locator("#plan-time").fill("");
    await submitPlan(page);

    const card = page.locator(".card-plan", { hasText: "Cabin weekend" });
    await card.getByText(/Fri 4 - Sun 6 Dec · Lena/).waitFor();
    await shot(page, "card-range");
    const saved = (await call("GET", "/api/plans", host.token)).plans[0];
    assert.equal(saved.forDate, "2026-12-04");
    assert.equal(saved.endsOn, "2026-12-06");
    assert.equal(saved.endsAt, null);

    await card.getByRole("button", { name: "Open details" }).click();
    const details = page.getByRole("dialog", { name: "Details" });
    await details.getByText(/Fri 4 - Sun 6 Dec · Lena/).waitFor();
    await shot(page, "details-range");
    await page.keyboard.press("Escape");
    await details.waitFor({ state: "detached" }).catch(() => {});

    await page.locator("#home-layout-toggle").click();
    const row = page.locator(".compact-row", { hasText: "Cabin weekend" });
    assert.equal((await row.locator(".compact-when").innerText()).trim(), "Fri 4 - Sun 6 Dec");
    await shot(page, "compact-range");
    await page.locator("#home-layout-toggle").click();

    // Edit opens on the saved end date. Shortening it updates the card.
    await card.locator(".card-more").click();
    await page.getByRole("menuitem", { name: "Edit", exact: true }).click();
    const edit = page.getByRole("dialog", { name: "Edit" });
    const editDate = edit.getByLabel("End date", { exact: true });
    await editDate.scrollIntoViewIfNeeded();
    assert.equal(await editDate.inputValue(), "2026-12-06");
    assert.equal(await editDate.getAttribute("id"), "admin-end-date");
    await shot(page, "edit-end-date");
    await editDate.fill("2026-12-05");
    await edit.getByRole("button", { name: "Save", exact: true }).click();
    await edit.waitFor({ state: "detached" });
    await card.getByText(/Fri 4 - Sat 5 Dec · Lena/).waitFor();
    assert.equal((await call("GET", "/api/plans", host.token)).plans[0].endsOn, "2026-12-05");

    // Putting the end date back on the start day makes it a one day plan again.
    await card.locator(".card-more").click();
    await page.getByRole("menuitem", { name: "Edit", exact: true }).click();
    await edit.getByLabel("End date", { exact: true }).fill("2026-12-04");
    await edit.getByRole("button", { name: "Save", exact: true }).click();
    await edit.waitFor({ state: "detached" });
    await card.getByText(/Tomorrow · Lena/).waitFor();
    assert.equal(await card.getByText(/ - /).count(), 0, "no range once it is one day");
    assert.equal((await call("GET", "/api/plans", host.token)).plans[0].endsOn, null);
    await shot(page, "card-one-day-again");
    assert.deepEqual(errors, []);
  } finally {
    await page.context().close();
  }
});

test("a Fri-Sun plan is on the home list and on Saturday in the calendar, and gone after Sunday", { timeout: 240_000 }, async () => {
  const { host, circle } = await signUp("Noor");
  const friend = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Kai", code: circle.inviteCode });
  await call("POST", "/api/plans", host.token, { note: "Lake trip", date: "2026-12-04", endsOn: "2026-12-06" });
  await call("POST", "/api/plans", host.token, { note: "Dinner run", date: "2026-12-04", time: "19:00", endsAt: "16:00", endsOn: "2026-12-06" });

  clock = SATURDAY;
  const page = await phone(360, 640, friend.token, circle.id);
  try {
    const lake = page.locator(".card-plan", { hasText: "Lake trip" });
    await lake.getByText(/Fri 4 - Sun 6 Dec · Noor/).waitFor();
    assert.equal(await lake.getAttribute("data-happening-now"), "1", "an all-day plan is on today, a middle day");
    const dinner = page.locator(".card-plan", { hasText: "Dinner run" });
    await dinner.getByText(/Fri 4 - Sun 6 Dec · 19:00 - 16:00 · Noor/).waitFor();
    assert.equal(await dinner.getAttribute("data-happening-now"), "1", "a timed Fri to Sun plan is on in the middle");
    await shot(page, "saturday-home");

    await page.locator(".tabbar").getByRole("button", { name: "Events", exact: true }).click();
    await page.locator(".events-view").waitFor();
    for (const day of ["2026-12-04", "2026-12-05", "2026-12-06"]) {
      await page.locator(`.cal-cell[data-day="${day}"] .cal-crowd`).first().waitFor();
    }
    assert.equal(await page.locator('.cal-cell[data-day="2026-12-03"] .cal-crowd').count(), 0);
    assert.equal(await page.locator('.cal-cell[data-day="2026-12-07"] .cal-crowd').count(), 0);
    await page.locator('.cal-cell[data-day="2026-12-05"]').click();
    const rows = page.locator(".cal-event");
    await rows.first().waitFor();
    assert.equal(await rows.count(), 2, "Saturday lists both");
    assert.match((await rows.filter({ hasText: "Lake trip" }).textContent()) || "", /Fri 4 - Sun 6 Dec/);
    await shot(page, "saturday-calendar");

    const past = (await call("GET", "/api/past", friend.token)).days.flatMap((day: { events: unknown[] }) => day.events);
    assert.equal(past.length, 0, "not past while it runs");
  } finally {
    await page.context().close();
  }

  clock = MONDAY;
  const later = await phone(360, 640, friend.token, circle.id);
  try {
    // Monday is within 48h of Sunday's end, so it stays on home, muted and marked Ended.
    const lakeLater = later.locator(".card-plan", { hasText: "Lake trip" });
    await lakeLater.locator(".ended-label").waitFor();
    assert.equal(await lakeLater.evaluate((node) => node.classList.contains("card-ended")), true, "muted after Sunday");
    const past = (await call("GET", "/api/past", friend.token)).days.flatMap((day: { events: Array<{ note: string }> }) => day.events.map((event) => event.note));
    assert.deepEqual(past.sort(), ["Dinner run", "Lake trip"]);
  } finally {
    await later.context().close();
  }
});
