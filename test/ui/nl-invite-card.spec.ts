import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { addDays, dayLabel, isoDate } from "../../src/lib/time.js";
import { skipWhatsNew } from "./whats-new-seen.js";
import { openAddChip, openChipField } from "./plan-sheet.js";
import { SIZES, UA, dismissPaymentReminder, useHangry } from "./harness.js";
import { testEmail } from "../http.js";

// The New plan sheet: one text input and a live invite card. Fake people only.
// Screenshots go to test/ui/screenshots/nl-invite-card (gitignored).
const SHOT_DIR = path.resolve("test/ui/screenshots/nl-invite-card");
const TZ = "UTC";
const hangry = useHangry({ tz: TZ });
const { call } = hangry;

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

const today = () => isoDate(Date.now(), TZ);

/** The next Friday from today, today included. */
function nextFriday(): string {
  const weekday = new Date(`${today()}T00:00:00Z`).getUTCDay();
  return addDays(today(), (5 - weekday + 7) % 7);
}

async function signedIn(width: number, height: number, mobile = true): Promise<{ page: Page; token: string }> {
  const host = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Hana" });
  const { circle } = await call("POST", "/api/circles", host.token, { name: "Cards" });
  hangry.confirmEmails();
  const context = await hangry.browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile, ...(mobile ? { userAgent: UA } : {}) });
  await skipWhatsNew(context);
  await context.addInitScript(([value, id]) => {
    localStorage.setItem("fn_install_later", String(Date.now()));
    localStorage.setItem("fn_installed", "1");
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_circle", id);
  }, [host.token, circle.id]);
  await context.route(/arcgisonline|tile\.openstreetmap|basemaps\.cartocdn|protomaps|\.pmtiles/, (route) => route.fulfill({ status: 204, body: "" }));
  await context.route(/\/api\/geocode/, (route) => route.fulfill({ json: { results: [] } }));
  const page = await context.newPage();
  await page.goto(hangry.baseUrl);
  await page.getByRole("heading", { name: "Now", exact: true, level: 1 }).waitFor();
  await dismissPaymentReminder(page);
  return { page, token: host.token };
}

/** Red orb, then the Plan for later tab: the plan sheet with nothing typed and every extra closed. */
async function openPlan(page: Page) {
  await page.getByRole("button", { name: "Let friends know you're free now" }).click();
  await page.locator("#sheet-tab-plan").click();
  await page.locator("form.sheet #plan-card").waitFor();
}

const text = (page: Page, id: string) => page.locator(id).innerText().then((value) => value.trim());

async function card(page: Page) {
  return {
    title: await text(page, "#plan-card-title"),
    date: await text(page, "#plan-card-date"),
    time: await text(page, "#plan-card-time"),
    place: await text(page, "#plan-card-place"),
  };
}

async function assertTapTargets(page: Page, ids: string[]) {
  for (const id of ids) {
    const box = await page.locator(id).boundingBox();
    assert.ok(box && box.height >= 43.5 && box.width >= 43.5, `${id} is at least 44px: ${box?.width}x${box?.height}`);
  }
}

const CARD_IDS = ["#plan-card-title", "#plan-card-date", "#plan-card-time", "#plan-card-place", "#plan-chip-category"];

test("typing a plan fills the card: title, day, time, place and category", { timeout: 180_000 }, async () => {
  const friday = nextFriday();
  const phrases: Array<[string, { title: string; date: string; time: string; place: string }]> = [
    ["tacos tomorrow 7 at luigi's", { title: "tacos", date: "Tomorrow", time: "19:00", place: "luigi's" }],
    ["Kino Freitag 20 Uhr im Delphi", { title: "Kino", date: dayLabel(friday, today()), time: "20:00", place: "Delphi" }],
    ["Brunch heute 11 Uhr", { title: "Brunch", date: "Today", time: "11:00", place: "Pick a place" }],
    ["board games", { title: "board games", date: "Pick a day", time: "Any time", place: "Pick a place" }],
    ["", { title: "Name your plan", date: "Pick a day", time: "Any time", place: "Pick a place" }],
  ];
  for (const [width, height] of SIZES) {
    const { page } = await signedIn(width, height);
    try {
      await openPlan(page);
      assert.equal((await page.locator("#sheet-note").getAttribute("placeholder")), "tacos tomorrow 7 at luigi's");
      await page.locator("form.sheet").getByText("Type it like you would text it.").waitFor();
      await assertTapTargets(page, CARD_IDS);
      for (const [phrase, want] of phrases) {
        await page.locator("#sheet-note").fill(phrase);
        assert.deepEqual(await card(page), want, `${phrase} at ${width}`);
        if (phrase.startsWith("tacos")) await shot(page, `typed-${width}`);
      }
      await page.locator("#sheet-note").fill("Pizza tomorrow 7pm");
      assert.equal(await page.locator("#plan-chip-category .pchip-auto").innerText(), "AUTO");
      assert.equal((await card(page)).time, "19:00");
      await assertTapTargets(page, CARD_IDS);
    } finally {
      await page.context().close();
    }
  }
});

test("the card is readable in the dark and light theme", { timeout: 120_000 }, async () => {
  for (const scheme of ["dark", "light"] as const) {
    const { page } = await signedIn(390, 844);
    try {
      await page.emulateMedia({ colorScheme: scheme });
      await openPlan(page);
      await page.locator("#sheet-note").fill("tacos tomorrow 7 at luigi's");
      assert.equal((await card(page)).title, "tacos");
      await shot(page, `theme-${scheme}`);
    } finally {
      await page.context().close();
    }
  }
});

test("a field set by hand is kept while the text keeps changing", { timeout: 120_000 }, async () => {
  const { page } = await signedIn(390, 844);
  try {
    await openPlan(page);
    const note = page.locator("#sheet-note");
    await note.fill("tacos tomorrow 7 at luigi's");
    const later = addDays(today(), 5);

    await page.locator("#plan-date").fill(later);
    await page.locator("#plan-time").fill("21:15");
    await openChipField(page, "place");
    await page.locator("#where-query").fill("Delphi");
    assert.equal((await card(page)).place, "Delphi", "the card follows the place picker as it is typed in");
    await shot(page, "edited-by-hand");

    await note.fill("pizza friday 9 at somewhere");
    const now = await card(page);
    assert.equal(now.title, "pizza");
    assert.equal(now.date, dayLabel(later, today()));
    assert.equal(now.time, "21:15");
    assert.equal(now.place, "Delphi");
    assert.equal(await page.locator("#plan-date").inputValue(), later);
    assert.equal(await page.locator("#plan-time").inputValue(), "21:15");

    await page.locator("#plan-any-time").click();
    assert.equal((await card(page)).time, "Any time");
    await note.fill("pizza friday 9 at somewhere else");
    assert.equal((await card(page)).time, "Any time", "Any time stays after more typing");

    await page.locator("#plan-card-title").click();
    assert.equal(await page.evaluate(() => document.activeElement?.id), "sheet-note", "the title puts the cursor back in the text input");
  } finally {
    await page.context().close();
  }
});

test("a plan with no day cannot be sent, and a past day is refused", { timeout: 120_000 }, async () => {
  const { page } = await signedIn(390, 844);
  try {
    await openPlan(page);
    let posted = false;
    page.on("request", (request) => { if (request.method() === "POST" && request.url().endsWith("/api/plans")) posted = true; });
    await page.locator("#sheet-note").fill("tacos at luigi's");
    assert.equal((await card(page)).date, "Pick a day");
    assert.equal(await page.locator("#plan-date").inputValue(), "", "no date is guessed from nothing");
    const add = page.locator(".sheet-dock").getByRole("button", { name: "Add plan", exact: true });
    await add.click();
    await page.locator(".toast", { hasText: "Pick a date from today on." }).waitFor();
    await page.locator("#plan-date").fill(addDays(today(), -2));
    assert.equal((await card(page)).date, "Pick a day", "a past day does not count");
    await add.click();
    await page.locator(".toast", { hasText: "Pick a date from today on." }).waitFor();

    await page.locator("#sheet-note").fill("");
    await page.locator("#plan-date").fill(addDays(today(), 2));
    await add.click();
    await page.locator("#plan-name-error").waitFor();
    assert.equal(posted, false);
  } finally {
    await page.context().close();
  }
});

/** Every element of the sheet that is wider than the sheet, or sticks out of its right edge. */
function tooWide(page: Page) {
  return page.locator("form.sheet").evaluate((sheet) => {
    const box = sheet.getBoundingClientRect();
    const out: string[] = [];
    if (sheet.scrollWidth > sheet.clientWidth) out.push(`sheet scrolls ${sheet.scrollWidth} > ${sheet.clientWidth}`);
    for (const node of sheet.querySelectorAll<HTMLElement>("*")) {
      const rect = node.getBoundingClientRect();
      if (rect.width && (rect.right > box.right + 0.5 || rect.left < box.left - 0.5)) out.push(`${node.tagName}.${node.className}#${node.id} ${Math.round(rect.left)}..${Math.round(rect.right)}`);
      const edge = node.parentElement ? node.parentElement.getBoundingClientRect().right : box.right;
      const flat = node.parentElement && getComputedStyle(node.parentElement).display === "contents";
      if (rect.width && !flat && getComputedStyle(node).position !== "absolute" && rect.right > edge + 0.5) out.push(`${node.tagName}.${node.className}#${node.id} pokes out of its parent by ${Math.round(rect.right - edge)}`);
      if (node.tagName !== "INPUT" && getComputedStyle(node).textOverflow !== "ellipsis" && node.scrollWidth > node.clientWidth + 1 && getComputedStyle(node).display !== "inline") out.push(`${node.tagName}.${node.className}#${node.id} scrolls ${node.scrollWidth} > ${node.clientWidth}`);
    }
    return out;
  });
}

test("a long text and a long place never make the sheet wider than the phone", { timeout: 120_000 }, async () => {
  const long = "a very long plan name that goes on and on tomorrow 7 at the extremely long named place called luigi's";
  for (const [width, height] of SIZES) {
    const { page } = await signedIn(width, height);
    try {
      await openPlan(page);
      assert.deepEqual(await tooWide(page), [], `empty sheet at ${width}`);
      await page.locator("#sheet-note").fill(long);
      for (const name of ["Description", "Link", "Repeat", "End time", "Who can see"]) await openAddChip(page, name);
      await page.locator("#sheet-description").fill("x".repeat(200));
      assert.deepEqual(await tooWide(page), [], `long text at ${width}`);
      await shot(page, `long-${width}`);
    } finally {
      await page.context().close();
    }
  }
});

test("edit by hand, add a description, send, and see the plan on home", { timeout: 180_000 }, async () => {
  const { page, token } = await signedIn(390, 844);
  try {
    await openPlan(page);
    await page.locator("#sheet-note").fill("tacos tomorrow 7 at luigi's");
    await openAddChip(page, "Description");
    await page.locator("#sheet-description").fill("Bring cash");
    await shot(page, "before-send");

    const created = page.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith("/api/plans"));
    await page.locator(".sheet-dock").getByRole("button", { name: "Add plan", exact: true }).click();
    const posted = (await created).request().postDataJSON();
    assert.equal(posted.note, "tacos", "the parsed title is sent, not the raw text");
    assert.equal(posted.date, addDays(today(), 1));
    assert.equal(posted.time, "19:00");
    assert.equal(posted.place, "luigi's");
    assert.equal(posted.description, "Bring cash");

    await page.locator(".card-plan").getByRole("heading", { name: "tacos" }).waitFor();
    const line = await page.locator(".card-plan", { has: page.getByRole("heading", { name: "tacos" }) }).locator(".card-body > p").first().innerText();
    assert.match(line, /^Tomorrow · 19:00 · Hana$/);
    await shot(page, "on-home");
    const plan = (await call("GET", "/api/plans", token)).plans.find((item: { note: string }) => item.note === "tacos");
    assert.equal(plan.forDate, addDays(today(), 1));
    assert.equal(plan.time, "19:00");
    assert.equal(plan.place, "luigi's");
  } finally {
    await page.context().close();
  }
});
