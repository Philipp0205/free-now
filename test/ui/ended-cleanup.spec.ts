import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { flushChatNotices } from "../../src/chat/chat.js";
import { skipWhatsNew } from "./whats-new-seen.js";
import { UA, useHangry } from "./harness.js";
import { testEmail } from "../http.js";

// Tue 10 Nov 2026, 12:00 in Berlin. Server and browser share this clock.
const NOW = Date.parse("2026-11-10T11:00:00Z");
const SHOT_DIR = path.resolve("test/ui/screenshots/ended-cleanup");
const TODAY = "2026-11-10";
const YESTERDAY = "2026-11-09";
const IN_TWO_DAYS = "2026-11-12";

const hangry = useHangry({ tz: "Europe/Berlin", now: () => NOW, beforeClose: () => flushChatNotices(true) });

async function open(width: number, height: number, token: string, circleId: string, mobile: boolean): Promise<Page> {
  hangry.confirmEmails();
  const context = await hangry.browser.newContext({
    viewport: { width, height },
    isMobile: mobile,
    hasTouch: mobile,
    userAgent: mobile ? UA : undefined,
  });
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

function cell(page: Page, day: string) {
  return page.locator(`.cal-cell[data-day="${day}"]`);
}

/** Alex's circle with Bea's events: ended, cancelled, over and still running. Fake data only. */
async function seed() {
  const alex = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Alex" });
  const circle = (await hangry.call("POST", "/api/circles", alex.token, { name: "Friends" })).circle;
  const bea = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Bea", code: circle.inviteCode });
  const plan = async (body: Record<string, unknown>): Promise<string> => (await hangry.call("POST", "/api/plans", bea.token, body)).plan.id;
  const brunch = await plan({ note: "Cancelled brunch", date: IN_TWO_DAYS, time: "11:00" });
  await hangry.call("POST", `/api/plans/${brunch}/reply`, alex.token, { reply: "in" });
  await hangry.call("POST", `/api/plans/${brunch}/chat`, bea.token, { text: "@Alex see you there" });
  await hangry.call("POST", "/api/socials", bea.token, { note: "Coffee on the steps" }).then((made) => hangry.call("DELETE", `/api/socials/${made.social.id}`, bea.token));
  const run = await plan({ note: "Morning run", date: "2026-11-11", time: "07:00" });
  const hike = await plan({ note: "Old hike", date: "2026-11-11" });
  const ski = await plan({ note: "Ski trip", date: "2026-11-11", endsOn: IN_TWO_DAYS });
  await plan({ note: "Evening pizza", date: TODAY, time: "20:00" });
  hangry.db.prepare("UPDATE plans SET for_date = ?, ends_at = ? WHERE id = ?").run(TODAY, Date.parse("2026-11-10T07:00:00Z"), run);
  hangry.db.prepare("UPDATE plans SET for_date = ? WHERE id IN (?, ?)").run(YESTERDAY, hike, ski);
  await hangry.call("DELETE", `/api/plans/${brunch}`, bea.token);
  return { alex, circle };
}

/** The Events tab, on Calendar, with `day` picked. */
async function openCalendar(page: Page, day: string) {
  await page.locator(".tabbar").getByRole("button", { name: "Events", exact: true }).click();
  await page.locator(".cal-grid").waitFor({ timeout: 10_000 });
  await page.locator(".cal-crowd").first().waitFor({ timeout: 10_000 });
  await cell(page, day).click();
}

async function dayTitles(page: Page): Promise<string[]> {
  return page.locator(".cal-list .cal-event strong").allTextContents();
}

async function checkCalendar(page: Page, tag: string, width: number) {
  await openCalendar(page, TODAY);
  const today = await dayTitles(page);
  assert.ok(today.includes("Ski trip") && today.includes("Evening pizza"), `${tag} today ${today}`);
  assert.ok(today.includes("Morning run"), `${tag} the over run today is listed, dimmed`);
  assert.match((await page.locator(".cal-event", { hasText: "Morning run" }).getAttribute("class")) || "", /\bpast\b/, `${tag} the run is past`);
  assert.ok(today.includes("Coffee on the steps"), `${tag} the ended free-now post that happened today is listed, dimmed`);
  assert.equal(today.includes("Old hike"), false, `${tag} Old hike is not on today`);
  assert.equal(today.includes("Cancelled brunch"), false, `${tag} the brunch is two days away`);
  assert.equal(await page.locator(".cal-event.over, .cal-crowd.over").count(), 0, `${tag} nothing is styled as ended`);
  assert.equal((await page.locator(".cal-day").textContent())?.includes("Ended"), false, `${tag} no Ended label`);
  assert.equal((await page.locator(".cal-title").textContent())?.trim(), "November 2026", tag);
  assert.match((await cell(page, TODAY).getAttribute("class")) || "", /today/, `${tag} today stays highlighted`);
  await page.locator(".cal-day").scrollIntoViewIfNeeded();
  await shot(page, `calendar-today-${width}.png`);
  await cell(page, YESTERDAY).click();
  assert.deepEqual([...(await dayTitles(page))].sort(), ["Old hike", "Ski trip"], `${tag} the running trip and the over hike are on yesterday`);
  assert.match((await page.locator(".cal-event", { hasText: "Old hike" }).getAttribute("class")) || "", /\bpast\b/, `${tag} the hike is past`);
  await cell(page, IN_TWO_DAYS).click();
  assert.deepEqual([...(await dayTitles(page))].sort(), ["Cancelled brunch", "Ski trip"], `${tag} the trip's last day, and the ended future brunch stays, marked Ended`);
  assert.match((await page.locator(".cal-event", { hasText: "Cancelled brunch" }).textContent()) || "", /Ended/, tag);
  await shot(page, `calendar-last-day-${width}.png`);
}

test("over events show dimmed on the calendar but are off alerts, an ended future plan stays on it; Past events keeps what happened", { timeout: 240_000 }, async () => {
  const { alex, circle } = await seed();

  const phone = await open(360, 640, alex.token, circle.id, true);
  const errors: string[] = [];
  phone.on("pageerror", (error) => errors.push(String(error)));
  try {
    await checkCalendar(phone, "360", 360);

    // The bell counts exactly the alerts that are listed.
    const listed = (await hangry.call("GET", `/api/notifications?circle=${circle.id}`, alex.token)).notifications as Array<{ kind: string; body: string }>;
    const bell = phone.locator(".screen-head .icon-btn[aria-label^='Alerts']");
    await phone.locator(".tabbar").getByRole("button", { name: "Now", exact: true }).click();
    await bell.waitFor();
    assert.equal(await bell.getAttribute("aria-label"), `Alerts, ${listed.length} unread`);
    await bell.click();
    await phone.locator(".alert-card").first().waitFor();
    const cards = await phone.locator(".alert-card").allInnerTexts();
    assert.equal(cards.length, listed.length, cards.join(" | "));
    const text = cards.join(" | ");
    assert.match(text, /Ski trip/);
    assert.match(text, /Evening pizza/);
    assert.match(text, /Bea ended Cancelled brunch/, "the ended notice stays");
    assert.doesNotMatch(text, /Bea: Cancelled brunch/, "no alert of the cancelled plan");
    assert.doesNotMatch(text, /see you there/, "no chat alert of the cancelled plan");
    assert.doesNotMatch(text, /Coffee on the steps/);
    assert.doesNotMatch(text, /Morning run/);
    await shot(phone, "alerts-360.png");
    await phone.getByRole("button", { name: "Back" }).click().catch(() => undefined);

    // Past events: what happened stays, the cancelled brunch is gone.
    await phone.locator(".tabbar").getByRole("button", { name: "Now", exact: true }).click();
    await phone.getByRole("button", { name: "Past events", exact: true }).click();
    await phone.getByRole("heading", { name: "Past events", exact: true }).waitFor();
    await phone.locator(".past-card").first().waitFor();
    const past = await phone.locator(".past-card h3").allTextContents();
    assert.deepEqual([...past].sort(), ["Coffee on the steps", "Morning run", "Old hike"].sort(), "Past events");
    await shot(phone, "past-events-360.png");
  } finally {
    await phone.context().close();
  }
  assert.deepEqual(errors, []);

  const desktop = await open(1280, 800, alex.token, circle.id, false);
  try {
    await checkCalendar(desktop, "1280", 1280);
  } finally {
    await desktop.context().close();
  }
});
