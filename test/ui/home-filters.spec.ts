import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { skipWhatsNew } from "./whats-new-seen.js";
import { UA, dismissPaymentReminder, useHangry } from "./harness.js";
import { testEmail } from "../http.js";

// Fake people only. Screenshots go to test/ui/screenshots/home-filters (gitignored).
const SHOT_DIR = path.resolve("test/ui/screenshots/home-filters");
const hangry = useHangry({ tz: "UTC" });
const call = hangry.call;
const KEY = "fn_home_filter";

function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  return page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

function daysAhead(days: number): string {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

async function start(name: string, code?: string) {
  return call("POST", "/api/auth/start", undefined, { email: testEmail(), name, ...(code ? { code } : {}) });
}

/** Hana is the viewer. Bea hosts a weekly and a monthly plan, a one-off Hana joined, and an old hike. Hana hosts a brunch. */
async function seed() {
  const hana = await start("Hana");
  const { circle } = await call("POST", "/api/circles", hana.token, { name: "Test crew" });
  const bea = await start("Bea", circle.inviteCode);
  hangry.confirmEmails();
  const date = daysAhead(1);
  await call("POST", "/api/plans", hana.token, { note: "Hana brunch", date, time: "10:00" });
  await call("POST", "/api/plans", bea.token, { note: "Weekly yoga", date, time: "11:00", recurrence: "weekly" });
  await call("POST", "/api/plans", bea.token, { note: "Monthly pottery", date, time: "12:00", recurrence: "monthly" });
  const dinner = (await call("POST", "/api/plans", bea.token, { note: "One-off dinner", date, time: "13:00" })).plan;
  await call("POST", `/api/plans/${dinner.id}/reply`, hana.token, { reply: "in" });
  const hike = (await call("POST", "/api/plans", bea.token, { note: "Old hike", date })).plan;
  hangry.db.prepare("UPDATE plans SET for_date = ?, ends_at = ?, ends_on = NULL WHERE id = ?").run(daysAhead(-1), Date.now() - 3 * 3_600_000, hike.id);
  return { hana, circleId: circle.id as string };
}

async function openAs(token: string, width: number, scheme: "dark" | "light" = "dark"): Promise<Page> {
  const context = await hangry.browser.newContext({
    viewport: { width, height: width === 320 ? 568 : 800 },
    colorScheme: scheme,
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    userAgent: UA,
  });
  await skipWhatsNew(context);
  await context.addInitScript((value) => {
    if (!localStorage.getItem("fn_token")) localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_installed", "1");
    localStorage.setItem("fn_install_later", String(Date.now()));
  }, token);
  const page = await context.newPage();
  await page.goto(hangry.baseUrl);
  await page.locator(".tabbar").waitFor();
  await dismissPaymentReminder(page);
  return page;
}

const chip = (page: Page, name: string) => page.locator(".home-chips").getByRole("button", { name, exact: true });
const card = (page: Page, text: string) => page.locator(".card", { hasText: text });
const pressed = async (page: Page, name: string) => (await chip(page, name).getAttribute("aria-pressed")) === "true";

async function expectCards(page: Page, shown: string[], gone: string[]) {
  for (const name of shown) await card(page, name).first().waitFor();
  for (const name of gone) assert.equal(await card(page, name).count(), 0, `${name} hidden`);
}

const ALL = ["Hana brunch", "Weekly yoga", "Monthly pottery", "One-off dinner"];

test("All is the default, Joining and Repeating filter the cards, Past lists ended events with chats", { timeout: 240_000 }, async () => {
  const { hana } = await seed();
  const page = await openAs(hana.token, 360);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  try {
    await expectCards(page, ALL, []);
    assert.ok(await pressed(page, "All"));
    assert.equal(await page.locator(".home-chips button").count(), 4);
    assert.equal(await page.getByRole("button", { name: "Joining only", exact: true }).count(), 0, "no Joining only on Now");
    await shot(page, "all-360");

    await chip(page, "Joining").click();
    await expectCards(page, ["Hana brunch", "One-off dinner"], ["Weekly yoga", "Monthly pottery"]);
    assert.ok(await pressed(page, "Joining") && !(await pressed(page, "All")));
    await shot(page, "joining-360");

    await chip(page, "Repeating").click();
    await expectCards(page, ["Weekly yoga", "Monthly pottery"], ["Hana brunch", "One-off dinner"]);
    await shot(page, "repeating-360");

    await page.route("**/api/past", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1200));
      await route.continue();
    });
    await chip(page, "Past").click();
    await page.locator(".section [aria-busy='true'] .ak-skeleton").first().waitFor();
    await shot(page, "past-loading-360");
    const past = page.locator(".card", { hasText: "Old hike" });
    await past.waitFor();
    assert.equal(await page.locator(".card").count(), 1, "only the ended card on Past");
    assert.equal(await page.locator(".past-day h2").first().textContent(), "Yesterday", "day heading stays");
    assert.ok(await past.evaluate((node) => node.classList.contains("card-ended")), "muted ended look");
    assert.equal(await past.locator(".ended-label").count(), 1);
    assert.equal(await past.getByRole("button", { name: "I'm in", exact: true }).count(), 0, "no joining on an ended card");
    assert.equal(await past.locator(".in-toggle").count(), 0);
    assert.equal(await past.locator(".chat-row").count(), 1, "the chat is reachable");
    assert.equal(await page.getByRole("button", { name: "Past events", exact: true }).count(), 0, "no bottom Past events button, the Past chip is the only way in");
    assert.equal(await page.locator(".past-entry").count(), 0);
    await shot(page, "past-360");

    await past.locator(".chat-row").click();
    // Since #234 an ended event's chat stays open: the composer is there and a message goes through.
    await page.locator("#chat-input").waitFor();
    assert.equal(await page.getByText("This chat is closed.").count(), 0);
    await page.locator("#chat-input").fill("Great hike!");
    await page.locator("#chat-input").press("Enter");
    await page.getByText("Great hike!").first().waitFor();
    await page.getByRole("button", { name: "Back" }).click();
    await chip(page, "Past").waitFor();
  } finally {
    await page.context().close();
  }
  assert.deepEqual(errors, []);
});

test("the choice is remembered across a reload, and a missing or unknown value falls back to All", { timeout: 240_000 }, async () => {
  const { hana } = await seed();
  const page = await openAs(hana.token, 360);
  try {
    assert.equal(await page.evaluate((key) => localStorage.getItem(key), KEY), null);
    await chip(page, "Repeating").click();
    assert.equal(await page.evaluate((key) => localStorage.getItem(key), KEY), "repeating");
    await page.reload();
    await dismissPaymentReminder(page, 500);
    await chip(page, "Repeating").waitFor();
    assert.ok(await pressed(page, "Repeating"));
    await expectCards(page, ["Weekly yoga"], ["Hana brunch"]);

    await chip(page, "Past").click();
    await page.locator(".card", { hasText: "Old hike" }).waitFor();
    await page.reload();
    await dismissPaymentReminder(page, 500);
    await page.locator(".card", { hasText: "Old hike" }).waitFor();
    assert.ok(await pressed(page, "Past"), "Past is loaded again after a reload");

    await page.evaluate((key) => localStorage.setItem(key, "bogus"), KEY);
    await page.reload();
    await dismissPaymentReminder(page, 500);
    await expectCards(page, ALL, []);
    assert.ok(await pressed(page, "All"));
  } finally {
    await page.context().close();
  }
});

test("a person with no events sees the chips, an empty All, and a friendly line on each other chip", { timeout: 240_000 }, async () => {
  const cy = await start("Cy");
  await call("POST", "/api/circles", cy.token, { name: "Quiet crew" });
  const page = await openAs(cy.token, 360);
  try {
    await chip(page, "All").waitFor();
    assert.equal(await page.locator(".card").count(), 0);
    assert.equal(await page.locator(".joining-empty").count(), 0, "All has its normal empty look");
    await shot(page, "empty-all-360");
    const lines: Record<string, string> = {
      Joining: "Nothing you're joining yet. Tap In on an event and it shows up here.",
      Repeating: "No repeating events yet.",
      Past: "Nothing here yet. Ended hangouts stay for 90 days.",
    };
    for (const [name, line] of Object.entries(lines)) {
      await chip(page, name).click();
      await page.locator(".joining-empty", { hasText: line }).waitFor();
      await shot(page, `empty-${name.toLowerCase()}-360`);
    }
    assert.equal(await page.getByRole("button", { name: "Past events", exact: true }).count(), 0);
  } finally {
    await page.context().close();
  }
});

test("the chips stay on one scrolling line at 320 wide, and the selected chip uses the accent", { timeout: 240_000 }, async () => {
  const { hana } = await seed();
  for (const [scheme, fill] of [["dark", "rgb(227, 22, 107)"], ["light", "rgb(194, 24, 91)"]] as const) {
    const page = await openAs(hana.token, 320, scheme);
    try {
      await chip(page, "All").waitFor();
      const info = await page.evaluate(() => {
        const row = document.querySelector(".home-chips") as HTMLElement;
        const tops = [...row.querySelectorAll("button")].map((b) => Math.round(b.getBoundingClientRect().top));
        const doc = document.scrollingElement as HTMLElement;
        return {
          overflowX: getComputedStyle(row).overflowX,
          oneLine: new Set(tops).size === 1,
          pageFits: doc.scrollWidth <= window.innerWidth,
          rowFits: row.getBoundingClientRect().right <= window.innerWidth,
        };
      });
      assert.equal(info.overflowX, "auto");
      assert.ok(info.oneLine, "one line");
      assert.ok(info.pageFits, "no page-wide horizontal scroll");
      assert.ok(info.rowFits, "the row stays inside the screen");
      const style = await chip(page, "All").evaluate((node) => {
        const css = getComputedStyle(node);
        return { background: css.backgroundColor, color: css.color };
      });
      assert.equal(style.background, fill, scheme);
      assert.equal(style.color, "rgb(255, 255, 255)");
      const plain = await chip(page, "Joining").evaluate((node) => getComputedStyle(node).backgroundColor);
      assert.notEqual(plain, fill, "unselected chips are not filled");
      await shot(page, `chips-320-${scheme}`);
    } finally {
      await page.context().close();
    }
  }
});

test("All keeps the muted ended card and the poll card from main, and the other chips leave the poll out", { timeout: 240_000 }, async () => {
  const { hana, circleId } = await seed();
  await call("POST", `/api/circles/${circleId}/availability-polls`, hana.token, {
    title: "Climbing day",
    options: [{ date: daysAhead(2) }, { date: daysAhead(3) }],
  });
  const page = await openAs(hana.token, 360);
  const poll = page.locator("article.ap-card", { hasText: "Climbing day" });
  const ended = page.locator(".card", { hasText: "Old hike" });
  try {
    await poll.waitFor();
    await ended.first().waitFor();
    assert.equal(await ended.first().locator(".ended-label").count(), 1, "the ended card is labelled");
    await expectCards(page, ALL, []);
    await shot(page, "all-poll-ended-360");
    for (const name of ["Joining", "Repeating", "Past"]) {
      await chip(page, name).click();
      assert.equal(await poll.count(), 0, `${name}: no poll card`);
    }
    await chip(page, "Joining").click();
    assert.equal(await ended.count(), 0, "Joining: an ended event Hana did not join stays out");
    await chip(page, "All").click();
    await poll.waitFor();
    await ended.first().waitFor();
  } finally {
    await page.context().close();
  }
});

test("Now has no Share invite button, and the Circle screen still has one", { timeout: 240_000 }, async () => {
  const { hana } = await seed();
  const page = await openAs(hana.token, 360);
  try {
    await chip(page, "All").waitFor();
    assert.equal(await page.getByRole("button", { name: "Share invite", exact: true }).count(), 0, "not on Now");
    assert.equal(await page.locator(".invite-chip").count(), 0);
    await page.locator(".tabbar").getByRole("button", { name: "Circle", exact: true }).click();
    await page.getByRole("button", { name: "Share invite", exact: true }).waitFor();
    fs.mkdirSync(path.resolve("test/ui/screenshots/home-polish"), { recursive: true });
    await page.screenshot({ path: path.resolve("test/ui/screenshots/home-polish/circle-share-invite-360.png") });
    await page.locator(".tabbar").getByRole("button", { name: "Now", exact: true }).click();
    await chip(page, "All").waitFor();
    assert.equal(await page.getByRole("button", { name: "Share invite", exact: true }).count(), 0);
    await page.screenshot({ path: path.resolve("test/ui/screenshots/home-polish/now-no-invite-360.png") });
  } finally {
    await page.context().close();
  }
});

test("Repeating shows a plan created with a JSON repeat rule", { timeout: 240_000 }, async () => {
  const { hana } = await seed();
  const date = daysAhead(2);
  const run = (await call("POST", "/api/plans", hana.token, {
    note: "Run club",
    date,
    time: "18:00",
    recurrence: { freq: "weekly", interval: 2, byDay: [1, 4] },
  })).plan;
  const page = await openAs(hana.token, 360);
  try {
    const boot = (await call("GET", "/api/plans?all=1", hana.token)).plans?.find((p: { id: string }) => p.id === run.id);
    if (boot) assert.equal(typeof boot.recurrence, "object", "the API sends the rule as an object");
    await chip(page, "Repeating").click();
    await expectCards(page, ["Run club", "Weekly yoga", "Monthly pottery"], ["Hana brunch", "One-off dinner"]);
    await shot(page, "repeating-json-rule-360");
  } finally {
    await page.context().close();
  }
});
