import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Locator, Page } from "playwright-core";
import { loadConfig } from "../../src/config.js";
import { materializeRecurringPlans } from "../../src/social/recurring-plans.js";
import { skipWhatsNew } from "./whats-new-seen.js";
import { openPlanSheet, openWhenEditor, submitPlan } from "./plan-sheet.js";
import { SIZES, UA, dismissPaymentReminder, useHangry } from "./harness.js";
import { testEmail } from "../http.js";

// Fake people only. Screenshots go to test/ui/screenshots (gitignored).
const SHOT_DIR = path.resolve("test/ui/screenshots/repeat-picker");
const hangry = useHangry({ tz: "UTC" });
const { call } = hangry;
const config = loadConfig({ PORT: "3000", DB_PATH: ":memory:", APP_TZ: "UTC" });

const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}-w${page.viewportSize()!.width}.png`) });
}

function daysAhead(days: number): string {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

const addDay = (iso: string, days: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const weekdayOf = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay();

/** The first Monday of an "every 2 weeks on Monday" rule started on a day: the nearest Monday on or after it. */
function mondayOnOrAfter(iso: string): string {
  return addDay(iso, (8 - weekdayOf(iso)) % 7);
}

/** "31 Mar", with the year when it is not the year of `today`. */
function shortDay(iso: string, today: string): string {
  const base = `${Number(iso.slice(8))} ${MONTH[Number(iso.slice(5, 7)) - 1]}`;
  return iso.slice(0, 4) === today.slice(0, 4) ? base : `${base} ${iso.slice(0, 4)}`;
}

/** Alex hosts a circle with Bea. */
async function seed(label: string) {
  const host = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Alex" });
  const { circle } = await call("POST", "/api/circles", host.token, { name: `Repeat ${label}` });
  const bea = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Bea", code: circle.inviteCode });
  hangry.confirmEmails();
  return { host, bea, circle };
}

async function phone(width: number, height: number, token: string, circleId: string): Promise<Page> {
  const context = await hangry.browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, userAgent: UA });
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

/** Index of each plan note among the cards, top to bottom. */
async function order(page: Page, notes: string[]): Promise<number[]> {
  const cards = await page.locator(".card-plan").allInnerTexts();
  return notes.map((note) => cards.findIndex((text) => text.includes(note)));
}

/** Sets the open custom editor to "every 2 weeks on Monday, until `until`". */
async function fillCustom(sheet: Locator, idBase: string, until: string) {
  const panel = sheet.locator(`#${idBase}-panel`);
  await panel.waitFor();
  await panel.locator(`#${idBase}-interval`).fill("2");
  for (const day of DOW) {
    const chip = panel.getByRole("button", { name: day, exact: true });
    const pressed = (await chip.getAttribute("aria-pressed")) === "true";
    if (pressed !== (day === "Mon")) await chip.click();
  }
  await panel.locator(`#${idBase}-end`).selectOption("until");
  await panel.locator(`#${idBase}-until`).fill(until);
}

test("the plan sheet offers presets and a custom editor, and the card shows the rule among the other plans", { timeout: 300_000 }, async () => {
  const { host, circle } = await seed("create");
  for (const [width, height] of SIZES) {
    const page = await phone(width, height, host.token, circle.id);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const note = `Climbing ${width}`;
    const date = daysAhead(2);
    const monday = mondayOnOrAfter(date);
    const until = addDay(monday, 28);
    const summary = `Every 2 weeks on Mon \u00b7 until ${shortDay(until, daysAhead(0))}`;
    try {
      await call("POST", "/api/plans", host.token, { note: `Before ${width}`, date: addDay(monday, -1), time: "09:00" });
      await call("POST", "/api/plans", host.token, { note: `After ${width}`, date: addDay(monday, 1), time: "09:00" });
      await openPlanSheet(page);
      const sheet = page.locator("form.sheet");
      const repeats = sheet.locator("#plan-repeat");
      await sheet.locator("#sheet-note").fill(note);
      await openWhenEditor(page);
      await sheet.locator("#plan-date").fill(date);
      await sheet.locator("#plan-time").fill("18:00");
      await sheet.locator("#plan-row-repeat .prow-label", { hasText: "Repeat" }).waitFor();
      await repeats.scrollIntoViewIfNeeded();
      assert.deepEqual(await repeats.locator("option").allInnerTexts(), [
        "Doesn't repeat", "Daily", `Weekly on ${["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][weekdayOf(date)]}`,
        await repeats.locator("option[value=monthly]").innerText(), "Custom\u2026",
      ]);
      assert.match(await repeats.locator("option[value=monthly]").innerText(), /^Monthly on the (1st|2nd|3rd|4th|last) \w+day$/);
      assert.equal(await repeats.inputValue(), "never", "starts on Doesn't repeat");

      await repeats.selectOption("custom");
      await fillCustom(sheet, "plan-repeat", until);
      await shot(page, "custom-editor");
      const panel = sheet.locator("#plan-repeat-panel");
      const box = await panel.boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= width + 1, `the editor fits ${width}`);
      await panel.getByRole("button", { name: "Done", exact: true }).click();
      await panel.waitFor({ state: "detached" });
      await sheet.locator("#plan-repeat-summary").waitFor();
      assert.equal(await sheet.locator("#plan-repeat-summary").innerText(), summary);
      assert.equal(await repeats.locator("option:checked").innerText(), `Custom: ${summary}`);
      await shot(page, "custom-summary");
      await submitPlan(page);

      const card = page.locator(".card-plan", { hasText: note });
      await card.getByText(summary, { exact: true }).waitFor();
      const mine = (await call("GET", "/api/plans", host.token)).plans.find((plan: { note: string }) => plan.note === note);
      assert.equal(mine.forDate, monday, "the date snaps to the first Monday");
      assert.deepEqual(mine.recurrence, { freq: "weekly", interval: 2, start: monday, byDay: [1], until });
      const [before, repeating, after] = await order(page, [`Before ${width}`, note, `After ${width}`]);
      assert.ok(before >= 0 && before < repeating && repeating < after, "sorted among the other plans by date");
      await card.scrollIntoViewIfNeeded();
      await shot(page, "card-sorted");

      await card.getByText(summary, { exact: true }).waitFor();
      await card.getByRole("button", { name: "Show people joining" }).click();
      const people = page.getByRole("dialog", { name: "People joining" });
      await people.getByText("Who's in").waitFor();
      assert.equal(await people.getByText(summary, { exact: true }).count(), 0, "the repeat marker stays on the card");
      await shot(page, "people-sheet");
      await page.keyboard.press("Escape");
      await page.getByRole("dialog", { name: "People joining" }).waitFor({ state: "detached" }).catch(() => {});
      assert.deepEqual(errors, []);
    } finally {
      await page.context().close();
    }
  }
});

test("Edit shows the saved rule, Custom starts from it, and a preset can replace it", { timeout: 180_000 }, async () => {
  const { host, circle } = await seed("edit");
  const date = daysAhead(1);
  const monday = mondayOnOrAfter(date);
  const until = addDay(monday, 28);
  const rule = { freq: "weekly", interval: 2, byDay: [1], until };
  await call("POST", "/api/plans", host.token, { note: "Board games", date, time: "20:00", recurrence: rule });
  await call("POST", "/api/plans", host.token, { note: "Quiet night", date: addDay(monday, 3), time: "20:00" });
  const page = await phone(360, 640, host.token, circle.id);
  try {
    const card = page.locator(".card-plan", { hasText: "Board games" });
    await card.waitFor();
    await card.locator(".card-more").click();
    await page.getByRole("menuitem", { name: "Edit", exact: true }).click();
    const edit = page.getByRole("dialog", { name: "Edit" });
    const repeats = edit.locator("#admin-repeat");
    await repeats.scrollIntoViewIfNeeded();
    const summary = `Every 2 weeks on Mon \u00b7 until ${shortDay(until, daysAhead(0))}`;
    assert.equal(await repeats.locator("option:checked").innerText(), `Custom: ${summary}`);
    await shot(page, "edit-rule");

    await repeats.selectOption("custom");
    const panel = edit.locator("#admin-repeat-panel");
    await panel.waitFor();
    assert.equal(await panel.locator("#admin-repeat-interval").inputValue(), "2", "Custom starts from the current rule");
    assert.equal(await panel.getByRole("button", { name: "Mon", exact: true }).getAttribute("aria-pressed"), "true");
    assert.equal(await panel.getByRole("button", { name: "Tue", exact: true }).getAttribute("aria-pressed"), "false");
    assert.equal(await panel.locator("#admin-repeat-until").inputValue(), until);
    await shot(page, "edit-custom-reopened");
    await panel.getByRole("button", { name: "Cancel", exact: true }).click();
    await panel.waitFor({ state: "detached" });
    assert.equal(await repeats.locator("option:checked").innerText(), `Custom: ${summary}`, "Cancel keeps the rule");

    await repeats.selectOption("daily");
    await edit.getByRole("button", { name: "Save", exact: true }).click();
    await edit.waitFor({ state: "detached" });
    await card.getByText("Every day", { exact: true }).waitFor();

    await card.locator(".card-more").click();
    await page.getByRole("menuitem", { name: "Edit", exact: true }).click();
    assert.equal(await repeats.inputValue(), "daily", "Edit opens on the saved preset");
    const stop = edit.getByRole("button", { name: "Stop repeating", exact: true });
    await stop.scrollIntoViewIfNeeded();
    await shot(page, "edit-stop");
    await stop.click();
    await stop.waitFor({ state: "detached" });
    await edit.getByRole("button", { name: "Save", exact: true }).click();
    await edit.waitFor({ state: "detached" });
    assert.equal(await card.locator(".repeat-line").count(), 0, "the line is gone after stopping");
    const plans = (await call("GET", "/api/plans", host.token)).plans;
    assert.equal(plans.find((plan: { note: string }) => plan.note === "Board games").recurrence, null);
  } finally {
    await page.context().close();
  }
});

test("a friend sees the line but cannot edit the host's plan", { timeout: 180_000 }, async () => {
  const { host, bea, circle } = await seed("friend");
  const date = daysAhead(1);
  await call("POST", "/api/plans", host.token, { note: "Pottery", date, time: "17:00", recurrence: "monthly" });
  const page = await phone(360, 640, bea.token, circle.id);
  try {
    const card = page.locator(".card-plan", { hasText: "Pottery" });
    await card.getByText(`Monthly on day ${Number(date.slice(8))}`, { exact: true }).waitFor();
    await shot(page, "friend-card-monthly");
    await card.locator(".card-more").click();
    assert.equal(await page.getByRole("menuitem", { name: "Edit", exact: true }).count(), 0, "a friend cannot edit the host's plan");
  } finally {
    await page.context().close();
  }
});

test("after a repeat rolls over there is still one card, with the same chat", { timeout: 180_000 }, async () => {
  const { host, bea, circle } = await seed("rollover");
  const date = daysAhead(1);
  const monday = mondayOnOrAfter(date);
  const made = (await call("POST", "/api/plans", host.token, { note: "Run club", date, time: "18:00", durationMin: 60, recurrence: { freq: "weekly", interval: 2, byDay: [1] } })).plan;
  await call("POST", "/api/plans", host.token, { note: "Between", date: addDay(monday, 7), time: "18:00" });
  await call("POST", `/api/plans/${made.id}/chat?circle=${circle.id}`, bea.token, { text: "I bring the water" });
  await call("POST", `/api/plans/${made.id}/join?circle=${circle.id}`, bea.token);
  // Seed the past: the plan ended an hour ago. Then run the rollover the way the server sweep does.
  hangry.db.prepare("UPDATE plans SET ends_at = ? WHERE id = ?").run(Date.now() - 3_600_000, made.id);
  await materializeRecurringPlans({ db: hangry.db, push: { async send() {} } as never, config, now: () => Date.now() });

  const next = addDay(monday, 14);
  const row = (hangry.db.prepare("SELECT id, for_date FROM plans WHERE note = 'Run club'").all() as Array<{ id: string; for_date: string }>)
    .map((plan) => ({ id: plan.id, for_date: plan.for_date }));
  assert.deepEqual(row, [{ id: made.id, for_date: next }], "the same row moved forward");
  const page = await phone(360, 640, host.token, circle.id);
  try {
    assert.equal(await page.locator(".card-plan", { hasText: "Run club" }).count(), 1, "one card");
    const [between, run] = await order(page, ["Between", "Run club"]);
    assert.ok(between >= 0 && between < run, "the card sorts by its next date");
    await page.locator(".card-plan", { hasText: "Run club" }).scrollIntoViewIfNeeded();
    await shot(page, "rolled-over-card");
    await page.locator("article", { has: page.locator("h3", { hasText: "Run club" }) }).locator(".chat-row").click();
    await page.locator(".chat-screen").waitFor();
    await page.locator(".chat-msg", { hasText: "I bring the water" }).waitFor();
    const chat = (await call("GET", `/api/plans/${made.id}/chat?circle=${circle.id}`, host.token)).chat;
    assert.equal(chat.closed, false, "the chat is writable again");
    await shot(page, "rolled-over-chat");
  } finally {
    await page.context().close();
  }
});
