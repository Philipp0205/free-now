import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { skipWhatsNew } from "./whats-new-seen.js";
import { openAddChip, openPlanDetails, openPlanSheet, pickPerson, submitPlan } from "./plan-sheet.js";
import { UA, dismissPaymentReminder, useHangry } from "./harness.js";
import { testEmail } from "../http.js";

// The Plan sheet: one screen with the text input, the invite card and the extras (End time, Repeat, Who can see).
// Fake people only. Screenshots go to test/ui/screenshots/planning-sheet (gitignored).
const SHOT_DIR = path.resolve("test/ui/screenshots/planning-sheet");
const hangry = useHangry({ tz: "UTC" });
const { call } = hangry;
const VIEWS = [
  { name: "phone", width: 390, height: 844, mobile: true },
  { name: "desktop", width: 1440, height: 900, mobile: false },
] as const;

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

function daysAhead(days: number): string {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** Hana hosts a circle with Camille, Daniel and Bea. */
async function seed() {
  const host = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Hana" });
  const { circle } = await call("POST", "/api/circles", host.token, { name: "Planning" });
  for (const name of ["Camille", "Daniel", "Bea"]) await call("POST", "/api/auth/start", undefined, { email: testEmail(), name, code: circle.inviteCode });
  hangry.confirmEmails();
  return { host, circle };
}

async function open(view: (typeof VIEWS)[number], token: string, circleId: string): Promise<Page> {
  const context = await hangry.browser.newContext({
    viewport: { width: view.width, height: view.height },
    isMobile: view.mobile,
    hasTouch: view.mobile,
    ...(view.mobile ? { userAgent: UA } : {}),
  });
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

/** Opens the Plan sheet with every optional part closed. */
async function openClosed(page: Page) {
  await page.getByRole("button", { name: "Let friends know you're free now" }).click();
  await page.locator("#sheet-tab-plan").click();
  await page.locator("form.sheet #plan-card").waitFor();
}

const chips = (page: Page) => page.locator("form.sheet .invite-pick-name");

/** The top of each selector, relative to the scrolled sheet, in the order given. */
async function tops(page: Page, order: string[]) {
  return page.locator("form.sheet").evaluate((root, selectors) => selectors.map((selector) => {
    const node = root.querySelector(selector);
    return node ? node.getBoundingClientRect().top + (root.querySelector(".sheet-scroll")!.scrollTop) : null;
  }), order);
}

function assertInOrder(order: string[], found: Array<number | null>) {
  found.forEach((top, index) => assert.ok(top !== null, `${order[index]} is on the sheet`));
  const sorted = [...found].sort((a, b) => (a as number) - (b as number));
  assert.deepEqual(found, sorted, `field order ${order.join(" > ")}: ${found.join(", ")}`);
}

test("the Plan sheet is one screen: input, card and the extras chips, with every opened extra below in order", { timeout: 120_000 }, async () => {
  const { host, circle } = await seed();
  for (const view of VIEWS) {
    const page = await open(view, host.token, circle.id);
    try {
      await openClosed(page);
      const sheet = page.locator("form.sheet");
      assert.equal(await sheet.getByRole("button", { name: "More options" }).count(), 0, "nothing is hidden behind More options");
      assert.equal((await sheet.locator("h2").innerText()).trim(), "Free now");
      assert.equal(await sheet.getByRole("heading", { name: "New plan" }).count(), 0, "the tabs are the head");
      assert.equal(await sheet.getByRole("button", { name: "I'm free now instead" }).count(), 0, "no link back, the Now tab does it");
      assert.equal(await sheet.getByRole("button", { name: "Add plan", exact: true }).count(), 1, "one submit button");
      for (const id of [".where", "#sheet-description", "#sheet-link", "#plan-repeat", ".invite-field", "#free-end-time"]) assert.equal(await sheet.locator(id).count(), 0, `${id} starts closed`);
      const first = ["h2", "#sheet-tab-plan", "#sheet-note", "#plan-card", "#plan-add-description", "#plan-add-share"];
      assertInOrder(first, await tops(page, first));
      for (const name of ["Description", "Link", "Repeat", "End time", "Who can see", "Photo", "Share my location"]) {
        assert.equal(await sheet.getByRole("button", { name, exact: true }).count(), 1, `${name} chip`);
      }
      await shot(page, `order-closed-${view.name}`);

      for (const name of ["Description", "Link", "Repeat", "End time", "Who can see"]) await openAddChip(page, name);
      const open = ["#plan-add-share", "#sheet-description", "#sheet-link", "#plan-repeat", "#free-end-time", ".invite-field"];
      assertInOrder(open, await tops(page, open));
      await shot(page, `order-open-${view.name}`);
      await sheet.locator(".invite-field").scrollIntoViewIfNeeded();
      await shot(page, `order-bottom-${view.name}`);
    } finally {
      await page.context().close();
    }
  }
});

test("the card keeps its day and time while the extras open and close", { timeout: 120_000 }, async () => {
  const { host, circle } = await seed();
  for (const view of VIEWS) {
    const page = await open(view, host.token, circle.id);
    try {
      const day = daysAhead(4);
      await openClosed(page);
      await page.locator("#sheet-note").fill("Tacos");
      await page.locator("#plan-date").fill(day);
      await page.locator("#plan-time").fill("19:00");
      assert.equal((await page.locator("#plan-card-time").innerText()).trim(), "19:00");
      await shot(page, `card-filled-${view.name}`);
      await openPlanDetails(page);
      await page.locator("#free-end-time").fill("21:00");
      assert.equal(await page.locator("#sheet-note").inputValue(), "Tacos");
      assert.equal(await page.locator("#plan-date").inputValue(), day);
      assert.equal(await page.locator("#plan-time").inputValue(), "19:00");
      assert.equal(await page.locator("#plan-add-end").getAttribute("aria-expanded"), "true");
    } finally {
      await page.context().close();
    }
  }
});

test("Who is it for finds friends despite typos, adds chips, and keeps Enter from saving", { timeout: 120_000 }, async () => {
  const { host, circle } = await seed();
  for (const view of VIEWS) {
    const page = await open(view, host.token, circle.id);
    try {
      await openPlanSheet(page);
      const field = page.locator("form.sheet .invite-field");
      const box = field.getByRole("combobox", { name: "Who is it for" });
      await box.scrollIntoViewIfNeeded();
      await field.getByText("Everyone in the circle can see it.").waitFor();
      let posted = false;
      page.on("request", (request) => { if (request.method() === "POST" && request.url().endsWith("/api/plans")) posted = true; });

      await pickPerson(field, "camile", "Camille");
      assert.deepEqual(await chips(page).allInnerTexts(), ["Camille"]);
      assert.equal(await box.inputValue(), "", "the query is cleared");
      assert.equal(await page.evaluate(() => document.activeElement?.id), "invite-query", "focus stays in the input");

      await box.fill("dnaiel");
      assert.equal(await box.getAttribute("aria-expanded"), "true");
      await box.press("ArrowDown");
      await box.press("Enter");
      assert.deepEqual(await chips(page).allInnerTexts(), ["Camille", "Daniel"]);
      assert.equal(posted, false, "Enter did not save the plan");
      await field.getByRole("option", { name: "Camille" }).count().then((count) => assert.equal(count, 0, "picked people leave the list"));
      await shot(page, `who-two-${view.name}`);

      await field.getByRole("button", { name: "Remove Camille", exact: true }).click();
      assert.deepEqual(await chips(page).allInnerTexts(), ["Daniel"]);
      await box.click();
      await box.press("Backspace");
      assert.equal(await chips(page).count(), 0, "Backspace on an empty input removes the last chip");
      await field.getByText("Everyone in the circle can see it.").waitFor();
      await box.press("Escape");
      assert.equal(await box.getAttribute("aria-expanded"), "false");
    } finally {
      await page.context().close();
    }
  }
});

test("saving creates a plan with the note, date, time, end, description, repeat and exactly the picked friends", { timeout: 120_000 }, async () => {
  const { host, circle } = await seed();
  for (const view of VIEWS) {
    const page = await open(view, host.token, circle.id);
    try {
      const day = daysAhead(5);
      const note = `Tacos ${view.name}`;
      await openPlanSheet(page);
      await openPlanDetails(page);
      await page.locator("#sheet-note").fill(note);
      await page.locator("#plan-date").fill(day);
      await page.locator("#plan-time").fill("19:00");
      await page.locator("#free-end-time").fill("21:00");
      await page.locator("#sheet-description").fill("Bring a jacket");
      await page.locator("#plan-repeat").selectOption("weekly");
      assert.match(await page.locator("#plan-repeat").locator("option:checked").innerText(), /^Weekly on /);
      const field = page.locator("form.sheet .invite-field");
      await pickPerson(field, "camile", "Camille");
      await pickPerson(field, "dnaiel", "Daniel");
      await shot(page, `before-save-${view.name}`);
      await submitPlan(page);
      await page.locator(".card-plan", { hasText: note }).waitFor();

      const plan = (await call("GET", "/api/plans", host.token)).plans.find((item: { note: string }) => item.note === note);
      assert.equal(plan.forDate, day);
      assert.equal(plan.time, "19:00");
      assert.equal(plan.endsAt, Date.parse(`${day}T21:00:00Z`));
      assert.equal(plan.description, "Bring a jacket");
      assert.deepEqual(plan.recurrence, { freq: "weekly", interval: 1, start: day, byDay: [new Date(`${day}T00:00:00Z`).getUTCDay()] });
      assert.deepEqual(plan.invitees.map((person: { name: string }) => person.name).sort(), ["Camille", "Daniel", "Hana"]);
    } finally {
      await page.context().close();
    }
  }
});

test("an end time error opens the End time field so it is never hidden", { timeout: 120_000 }, async () => {
  const { host, circle } = await seed();
  const page = await open(VIEWS[0], host.token, circle.id);
  try {
    await openClosed(page);
    await page.locator("#plan-date").fill(daysAhead(3));
    const end = page.locator("#plan-add-end");
    await end.click();
    await page.locator("#free-end-time").fill("21:00");
    await end.click();
    assert.equal(await end.getAttribute("aria-expanded"), "false");
    await submitPlan(page);
    assert.equal(await end.getAttribute("aria-expanded"), "true", "the error opened the field");
    await page.getByText("Pick a start time to set an end.").waitFor();
    await shot(page, "error-opens-end");
  } finally {
    await page.context().close();
  }
});
