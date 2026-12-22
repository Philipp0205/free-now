import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { addDays, isoDate } from "../../src/lib/time.js";
import { whenLine } from "../../public/js/plans/invite-card-logic.js";
import { skipWhatsNew } from "./whats-new-seen.js";
import { SIZES, UA, dismissPaymentReminder, useHangry } from "./harness.js";
import { testEmail } from "../http.js";

// The New plan sheet: the fields sit under the text field and fill live, and the head stays while typing. Fake data only.
// Screenshots go to test/ui/screenshots/plan-fields (gitignored).
const SHOT_DIR = path.resolve("test/ui/screenshots/plan-fields");
const TZ = "UTC";
const hangry = useHangry({ tz: TZ });
const { call } = hangry;
const TEXT = "Kino morgen 20:00 bei Delphi";

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

/** A phone signed in as Hana with the New plan sheet open. `friends` join her circle. */
async function openPlan(width: number, height: number, friends: string[] = []) {
  const host = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Hana" });
  const { circle } = await call("POST", "/api/circles", host.token, { name: "Fields" });
  for (const name of friends) await call("POST", "/api/auth/start", undefined, { email: testEmail(), name, code: circle.inviteCode });
  hangry.confirmEmails();
  const context = await hangry.browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, userAgent: UA });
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
  await page.getByRole("button", { name: "Let friends know you're free now" }).click();
  await page.locator("form.sheet #sheet-note").waitFor();
  return page;
}

const box = async (page: Page, selector: string) => (await page.locator(selector).boundingBox())!;

test("the fields are visible under the text field and above Description while typing", { timeout: 180_000 }, async () => {
  for (const [width, height] of SIZES) {
    const page = await openPlan(width, height);
    try {
      await page.locator("#sheet-note").focus();
      await page.keyboard.type("Kino");
      const note = await box(page, ".plan-field");
      const description = await box(page, "#plan-row-description");
      for (const id of ["#plan-card-title", "#plan-card-when", "#plan-card-place"]) {
        await page.locator(id).waitFor({ state: "visible" });
        const field = await box(page, id);
        assert.ok(field.y >= note.y + note.height - 1, `${id} is below the text field at ${width}`);
        assert.ok(field.y + field.height <= description.y + 1, `${id} is above the Description row at ${width}`);
      }
      assert.equal(await page.locator("#sheet-note").evaluate((node) => document.activeElement === node), true, "the text field keeps focus");
      await shot(page, `typing-${width}`);
    } finally {
      await page.context().close();
    }
  }
});

test("typing fills title, day, time and place live, with no Enter", { timeout: 120_000 }, async () => {
  const page = await openPlan(390, 844);
  try {
    await page.locator("#sheet-note").pressSequentially(TEXT);
    const tomorrow = addDays(isoDate(Date.now(), TZ), 1);
    await page.locator("#plan-card-place", { hasText: "Delphi" }).waitFor();
    assert.equal(await page.locator("#plan-card-title").inputValue(), "Kino");
    assert.equal((await page.locator("#plan-card-when").innerText()).trim(), whenLine(tomorrow, "20:00"));
    assert.equal((await page.locator("#plan-card-place").innerText()).trim(), "Delphi");
    assert.equal(await page.locator("#sheet-note").inputValue(), TEXT, "the text stays editable");
    assert.ok((await page.locator("#plan-mirror mark").count()) >= 2, "the highlights stay in the text");
    assert.match(await page.locator("#plan-chip-category .plan-pill-text").innerText(), /culture/, "the pill shows the guessed category");
    await shot(page, "live-fill");
  } finally {
    await page.context().close();
  }
});

test("a title edited by hand survives more typing in the text", { timeout: 120_000 }, async () => {
  const page = await openPlan(390, 844);
  try {
    await page.locator("#sheet-note").fill("Kino morgen 20:00");
    await page.locator("#plan-card-title").fill("Movie night");
    await page.locator("#sheet-note").focus();
    await page.keyboard.press("End");
    await page.keyboard.type(" bei Delphi");
    await page.locator("#plan-card-place", { hasText: "Delphi" }).waitFor();
    assert.equal(await page.locator("#plan-card-title").inputValue(), "Movie night");
    await page.locator("#sheet-note").fill("Pizza morgen 21:00 bei Delphi");
    assert.equal(await page.locator("#plan-card-title").inputValue(), "Movie night", "later text does not replace the hand edited title");
    await shot(page, "title-by-hand");
  } finally {
    await page.context().close();
  }
});

test("a later sentence is details and a lone street is the place", { timeout: 120_000 }, async () => {
  const page = await openPlan(390, 844);
  try {
    await page.locator("#sheet-note").pressSequentially("Tacos tomorrow 7pm. Description. Augustenstr.");
    await page.locator("#plan-card-place", { hasText: "Augustenstr." }).waitFor();
    assert.equal(await page.locator("#plan-card-title").inputValue(), "Tacos");
    assert.equal((await page.locator("#plan-card-when").innerText()).trim(), whenLine(addDays(isoDate(Date.now(), TZ), 1), "19:00"));
    assert.equal((await page.locator("#plan-row-description .prow-value").innerText()).trim(), "Description");
    assert.deepEqual(await page.locator("#plan-mirror mark.hl-description").allInnerTexts(), ["Description"]);
    assert.deepEqual(await page.locator("#plan-mirror mark.hl-place").allInnerTexts(), ["Augustenstr."]);
    await shot(page, "street-place");
  } finally {
    await page.context().close();
  }
});

test("details and link edited by hand take focus and survive more typing", { timeout: 120_000 }, async () => {
  const page = await openPlan(390, 844, ["Bea"]);
  try {
    await page.locator("#sheet-note").fill("Tacos tomorrow 7pm. Description");
    await page.locator("#plan-row-description").click();
    assert.equal(await page.locator("#sheet-description").evaluate((n) => document.activeElement === n), true, "details field is focused");
    await page.locator("#sheet-description").fill("My own notes");
    await page.locator("#plan-row-link").click();
    assert.equal(await page.locator("#sheet-link").evaluate((n) => document.activeElement === n), true, "link field is focused");
    await page.locator("#sheet-link").fill("https://example.org/menu");
    await page.locator("#sheet-note").fill("Tacos tomorrow 7pm. Description. Augustenstr.");
    await page.locator("#plan-card-place", { hasText: "Augustenstr." }).waitFor();
    assert.equal(await page.locator("#sheet-description").inputValue(), "My own notes");
    assert.equal(await page.locator("#sheet-link").inputValue(), "https://example.org/menu");
    await page.locator("#plan-row-who").click();
    assert.equal(await page.locator("#invite-query").evaluate((n) => document.activeElement === n), true, "who search is focused");
    await shot(page, "rows-by-hand");
  } finally {
    await page.context().close();
  }
});

/** Every input, select or textarea in the sheet that is neither the text field nor inside the plan list. */
const editorsOutsideList = (page: Page) => page.evaluate(() => [...document.querySelectorAll("form.sheet input, form.sheet select, form.sheet textarea")]
  .filter((node) => node.id !== "sheet-note" && !node.closest("#plan-card"))
  .map((node) => node.id || node.tagName));

test("every row is edited inline, nothing opens under the list, and the edits survive more typing", { timeout: 180_000 }, async () => {
  for (const [width, height] of SIZES) {
    const page = await openPlan(width, height, ["Bea"]);
    try {
      await page.locator("#sheet-note").fill("Tacos tomorrow 7pm. Description. Augustenstr.");
      await page.locator("#plan-card-place", { hasText: "Augustenstr." }).waitFor();
      await page.locator("#plan-card-edit-when").click();
      await page.locator("#plan-time").fill("20:30");
      await page.locator("#free-end-time").fill("22:15");
      await page.locator("#plan-row-repeat").click();
      await page.locator("#plan-repeat").selectOption("daily");
      await page.locator("#plan-row-place").click();
      assert.equal(await page.locator("#where-query").inputValue(), "Augustenstr.", "the place text is the editor");
      await page.locator("#where-query").fill("Luigis");
      assert.equal(await page.locator("#plan-row-place .prow-pop").evaluate((node) => getComputedStyle(node).position), "absolute", "suggestions float over the content");
      await page.locator("#plan-row-place .where-status.is-searching").waitFor({ state: "hidden" });
      await page.locator("#plan-row-place .prow-close").click();
      assert.equal(await page.locator("#plan-card-place").innerText(), "Luigis", "closing the row shows the typed place");
      await page.locator("#plan-row-description").click();
      await page.locator("#sheet-description").fill("Bring cash");
      await page.locator("#plan-row-link").click();
      await page.locator("#sheet-link").fill("https://luigis.example/menu");
      await page.locator("#plan-row-who").click();
      await page.locator("#invite-query").fill("be");
      await page.locator("#plan-row-who").getByRole("option", { name: "Bea", exact: true }).click();
      await page.locator("#plan-card-title").fill("Taco night");
      assert.deepEqual(await editorsOutsideList(page), [], `no editor under the list at ${width}`);
      assert.equal(await page.locator("form.sheet .where, form.sheet .repeat-picker, form.sheet .invite-field, form.sheet #plan-when-editor").evaluateAll((nodes) => nodes.filter((node) => !node.closest("#plan-card")).length), 0, "no editor block outside the list");
      await shot(page, `inline-${width}`);
      await page.locator("#sheet-note").fill("Pizza friday 9pm. Other words. Elsewhere");
      assert.equal(await page.locator("#plan-card-title").inputValue(), "Taco night");
      assert.equal(await page.locator("#plan-time").inputValue(), "20:30");
      assert.equal(await page.locator("#free-end-time").inputValue(), "22:15");
      assert.equal(await page.locator("#plan-repeat").inputValue(), "daily");
      assert.equal(await page.locator("#plan-card-place").innerText(), "Luigis");
      assert.equal(await page.locator("#sheet-description").inputValue(), "Bring cash");
      assert.equal(await page.locator("#sheet-link").inputValue(), "https://luigis.example/menu");
      assert.deepEqual(await page.locator("#plan-row-who .invite-pick-name").allInnerTexts(), ["Bea"]);
      assert.deepEqual(await editorsOutsideList(page), [], "still no editor under the list");
    } finally {
      await page.context().close();
    }
  }
});

test("with the text field focused and the viewport shrunk, the New plan title and subtitle stay in view", { timeout: 120_000 }, async () => {
  for (const [width, height] of SIZES) {
    const page = await openPlan(width, height);
    try {
      await page.locator("#plan-help").click();
      await page.locator("#sheet-note").focus();
      await page.setViewportSize({ width, height: Math.round(height * 0.55) });
      await page.evaluate(() => {
        window.visualViewport?.dispatchEvent(new Event("resize"));
        window.dispatchEvent(new Event("resize"));
      });
      await page.waitForTimeout(600);
      const seen = await page.evaluate(() => {
        const view = window.visualViewport?.height ?? window.innerHeight;
        const inside = (selector: string) => {
          const node = document.querySelector(selector) as HTMLElement | null;
          const rect = node?.getBoundingClientRect();
          return Boolean(node && rect && rect.height > 0 && getComputedStyle(node).display !== "none" && rect.top >= -1 && rect.bottom <= view + 1);
        };
        return { view, title: inside("form.sheet h2"), help: inside("#plan-help"), intro: inside("form.sheet .plan-intro"), panel: inside("#plan-help-panel"), note: inside("#sheet-note"), dock: inside(".sheet-dock") };
      });
      const info = JSON.stringify(seen);
      assert.ok(seen.title && seen.help && seen.intro, `title, (?) and subtitle are in view ${info}`);
      assert.ok(seen.panel, `the open help panel is in view ${info}`);
      assert.ok(seen.note && seen.dock, `the text field and dock are in view ${info}`);
      assert.equal((await page.locator("form.sheet h2").innerText()).trim(), "New plan");
      await shot(page, `shrunk-${width}`);
    } finally {
      await page.context().close();
    }
  }
});

test("with the keyboard up the focused text field is fully visible and Description clears the dock", { timeout: 180_000 }, async () => {
  for (const [width, height, shrunk] of [[390, 844, Math.round(844 * 0.55)], [412, 915, 500]]) {
    const page = await openPlan(width, height);
    try {
      await page.locator("#sheet-note").focus();
      await page.setViewportSize({ width, height: shrunk });
      await page.evaluate(() => {
        window.visualViewport?.dispatchEvent(new Event("resize"));
        window.dispatchEvent(new Event("resize"));
      });
      await page.waitForTimeout(600);
      const compact = await page.evaluate(() => ({
        rows: [...document.querySelectorAll(".plan-rows .prow")].map((row) => row.getBoundingClientRect().height),
        list: document.querySelector(".plan-rows")!.getBoundingClientRect().height,
      }));
      assert.ok(compact.rows.length === 7 && compact.rows.every((h) => h <= 36.5), `the rows are compact ${JSON.stringify(compact)}`);
      assert.ok(compact.list < 300, `the list is short ${JSON.stringify(compact)}`);
      const measure = () => page.evaluate(() => {
        const rect = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
        const scroll = rect(".sheet-scroll");
        return { top: scroll.top + 12, note: rect("#sheet-note"), description: rect("#plan-row-description"), dock: rect(".sheet-dock").top };
      });
      const seen = await measure();
      const info = JSON.stringify(seen);
      assert.ok(seen.note.top >= seen.top, `the text field top is not under the head ${info}`);
      assert.ok(seen.note.bottom <= seen.dock, `the text field is above the dock ${info}`);
      await shot(page, `kb-note-${width}x${shrunk}`);
      await page.locator(".sheet-scroll").evaluate((node) => { node.scrollTop = node.scrollHeight; });
      const end = await measure();
      assert.ok(end.description.bottom <= end.dock + 1, `Description is above the dock ${JSON.stringify(end)}`);
      await shot(page, `kb-bottom-${width}x${shrunk}`);
    } finally {
      await page.context().close();
    }
  }
});

const EXAMPLE = "Tacos every tuesday 7pm at luigis. Bring cash https://luigis.example/menu with max, tim";
const FIELDS = ["title", "when", "place", "description", "link", "who"];

/** The next Tuesday from now (UTC), today included unless 19:00 has passed. */
function nextTuesday() {
  const now = new Date();
  const weekday = now.getUTCDay();
  const passed = now.getUTCHours() * 60 + now.getUTCMinutes() > 19 * 60;
  const ahead = (2 - weekday + 7) % 7;
  return addDays(isoDate(Date.now(), TZ), ahead === 0 && passed ? 7 : ahead);
}

/** The colour a row's dot is painted in, and the colour of the box-shadow underline of the first mark of that field. */
const colours = (page: Page, field: string) => page.evaluate((f) => {
  const dot = getComputedStyle(document.querySelector(`.prow[data-f="${f}"] .prow-dot`)!);
  const mark = document.querySelector(`#plan-mirror mark.hl-${f}`);
  const shadow = mark ? getComputedStyle(mark).boxShadow : "";
  return { dot: dot.backgroundColor, boxShadow: dot.boxShadow, underline: shadow, hasMark: Boolean(mark) };
}, field);

test("an empty sheet guides the text with muted hints, and each row is one compact line", { timeout: 180_000 }, async () => {
  for (const [width, height] of SIZES) {
    const page = await openPlan(width, height);
    try {
      const hints: Record<string, string> = {
        "#plan-card-place": "Amanda's",
        "#plan-row-description .prow-value": "I will make the invite.",
        "#plan-row-link .prow-value": "https://tacos.example/invite",
        "#plan-row-repeat .prow-value": "Every Wednesday",
        "#plan-row-who .prow-value": "Everyone",
        "#plan-card-when": "Wednesday 19:00",
      };
      for (const [selector, text] of Object.entries(hints)) assert.equal((await page.locator(selector).innerText()).trim(), text, selector);
      assert.equal(await page.locator("#plan-card-title").getAttribute("placeholder"), "Tacos");
      assert.equal(await page.locator(".plan-rows .prow.is-missing").count(), 6, "every row but the title shows muted");
      const heights = await page.locator(".plan-rows .prow").evaluateAll((rows) => rows.map((row) => row.getBoundingClientRect().height));
      assert.equal(heights.length, 7);
      for (const h of heights) assert.ok(h >= 36 && h <= 40.5, `a row is 36 to 40px tall: ${heights}`);
      assert.equal(await page.locator("#plan-card .plan-camera, #plan-card .plan-card-top, .plan-card").count(), 0, "the gradient card is gone");
      await shot(page, `hints-${width}`);
    } finally {
      await page.context().close();
    }
  }
});

test("the suggested sentence fills and creates a public weekly plan on a phone", { timeout: 120_000 }, async () => {
  const page = await openPlan(360, 640, ["Max", "Tim"]);
  try {
    const text = "Tacos every Wednesday 19:00 at Amanda's. I will make the invite. https://tacos.example/invite invite everyone";
    assert.equal(await page.locator("#sheet-note").getAttribute("placeholder"), text);
    await page.getByText("Type a sentence like this and the fields fill in.").waitFor();
    await shot(page, "suggested-empty-360");
    await page.locator("#sheet-note").click();
    await page.locator("#sheet-note").fill(text);
    assert.equal(await page.locator("#plan-card-title").inputValue(), "Tacos");
    assert.match(await page.locator("#plan-card-when").innerText(), /^Wed .*19:00$/);
    assert.match(await page.locator("#plan-row-repeat .prow-value").innerText(), /Wed/);
    assert.equal(await page.locator("#plan-card-place").innerText(), "Amanda's");
    assert.equal(await page.locator("#plan-row-description .prow-value").innerText(), "I will make the invite.");
    assert.equal(await page.locator("#plan-row-link .prow-value").innerText(), "tacos.example");
    assert.equal(await page.locator("#plan-row-who .prow-value").innerText(), "Everyone");
    assert.equal(await page.locator("#plan-row-who.is-missing").count(), 0);
    await shot(page, "suggested-filled-360");
    const created = page.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith("/api/plans"));
    await page.locator(".sheet-dock").getByRole("button", { name: "Add plan", exact: true }).click();
    const response = await created;
    assert.equal(response.status(), 201);
    const posted = response.request().postDataJSON();
    assert.equal(posted.note, "Tacos");
    assert.equal(posted.time, "19:00");
    assert.equal(new Date(`${posted.date}T00:00:00Z`).getUTCDay(), 3);
    assert.equal(posted.place, "Amanda's");
    assert.equal(posted.description, "I will make the invite.");
    assert.equal(posted.link, "https://tacos.example/invite");
    assert.deepEqual(posted.invitees, []);
    assert.deepEqual({ freq: posted.recurrence.freq, byDay: posted.recurrence.byDay }, { freq: "weekly", byDay: [3] });
  } finally {
    await page.context().close();
  }
});

test("typing the example fills and colours every row and underlines each part in the text", { timeout: 180_000 }, async () => {
  for (const [width, height] of SIZES) {
    const page = await openPlan(width, height, ["Max", "Tim"]);
    try {
      await page.locator("#sheet-note").fill(EXAMPLE);
      await page.locator("#plan-card-place", { hasText: "luigis" }).waitFor();
      assert.equal(await page.locator("#plan-card-title").inputValue(), "Tacos");
      assert.equal((await page.locator("#plan-card-when").innerText()).trim(), whenLine(nextTuesday(), "19:00"));
      assert.match((await page.locator("#plan-row-repeat .prow-value").innerText()).trim(), /Tue/);
      assert.equal((await page.locator("#plan-card-place").innerText()).trim(), "luigis");
      assert.equal((await page.locator("#plan-row-description .prow-value").innerText()).trim(), "Bring cash");
      assert.equal((await page.locator("#plan-row-link .prow-value").innerText()).trim(), "luigis.example");
      assert.equal((await page.locator("#plan-row-who .prow-value").innerText()).trim(), "Max, Tim");
      assert.equal(await page.locator(".plan-rows .prow.is-missing").count(), 0, "nothing is missing");
      const marks = async (kind: string) => (await page.locator(`#plan-mirror mark.hl-${kind}`).allInnerTexts()).map((text) => text.trim());
      assert.deepEqual(await marks("title"), ["Tacos"]);
      assert.deepEqual(await marks("when"), ["every tuesday 7pm"]);
      assert.deepEqual(await marks("place"), ["at luigis"]);
      assert.deepEqual(await marks("description"), ["Bring cash"]);
      assert.deepEqual(await marks("link"), ["https://luigis.example/menu"]);
      assert.deepEqual(await marks("who"), ["with max, tim"]);
      for (const field of FIELDS) {
        const seen = await colours(page, field);
        assert.ok(seen.hasMark && seen.underline.includes(seen.dot), `the ${field} row dot ${seen.dot} matches its underline ${seen.underline}`);
      }
      const all = await Promise.all(FIELDS.map(async (field) => (await colours(page, field)).dot));
      assert.equal(new Set(all).size, FIELDS.length, `each field has its own colour ${all}`);
      assert.equal(await page.locator("#sheet-note").inputValue(), EXAMPLE, "the text stays as typed");
      await shot(page, `example-${width}`);
    } finally {
      await page.context().close();
    }
  }
});

test("a with-phrase of strangers is its own who mark, not details, and is listed as not in the circle", { timeout: 120_000 }, async () => {
  const page = await openPlan(390, 844);
  try {
    await page.locator("#sheet-note").fill(EXAMPLE);
    await page.locator("#plan-card-place", { hasText: "luigis" }).waitFor();
    assert.deepEqual((await page.locator("#plan-mirror mark.hl-who").allInnerTexts()).map((text) => text.trim()), ["with max, tim"]);
    assert.deepEqual((await page.locator("#plan-mirror mark.hl-description").allInnerTexts()).map((text) => text.trim()), ["Bring cash"]);
    const details = (await page.locator("#plan-row-description .prow-value").innerText()).trim();
    assert.equal(details, "Bring cash");
    assert.ok(!details.includes("with"), "details leave out the with-phrase");
    assert.equal((await page.locator("#plan-row-who .prow-value").innerText()).trim(), "max, tim (not in your circle)");
    await shot(page, "strangers");
  } finally {
    await page.context().close();
  }
});

test("the same example with real friends fills the Who row with their names", { timeout: 120_000 }, async () => {
  const page = await openPlan(390, 844, ["Ben", "Clara"]);
  try {
    await page.locator("#sheet-note").fill("Tacos every tuesday 7pm at luigis. Bring cash https://luigis.example/menu with ben, clara");
    await page.locator("#plan-card-place", { hasText: "luigis" }).waitFor();
    assert.equal((await page.locator("#plan-row-who .prow-value").innerText()).trim(), "Ben, Clara");
    assert.deepEqual((await page.locator("#plan-mirror mark.hl-who").allInnerTexts()).map((text) => text.trim()), ["with ben, clara"]);
    assert.equal((await page.locator("#plan-row-description .prow-value").innerText()).trim(), "Bring cash");
    await shot(page, "friends");
  } finally {
    await page.context().close();
  }
});

test("the example is sent as a repeating plan with its link, details and friends", { timeout: 120_000 }, async () => {
  const page = await openPlan(390, 844, ["Max", "Tim"]);
  try {
    await page.locator("#sheet-note").fill(EXAMPLE);
    await page.locator("#plan-card-place", { hasText: "luigis" }).waitFor();
    const created = page.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith("/api/plans"));
    await page.locator(".sheet-dock").getByRole("button", { name: "Add plan", exact: true }).click();
    const posted = (await created).request().postDataJSON();
    assert.equal(posted.note, "Tacos");
    assert.equal(posted.date, nextTuesday());
    assert.equal(posted.time, "19:00");
    assert.equal(posted.place, "luigis");
    assert.equal(posted.link, "https://luigis.example/menu");
    assert.equal(posted.description, "Bring cash");
    assert.equal(posted.invitees.length, 2);
    assert.deepEqual({ freq: posted.recurrence.freq, byDay: posted.recurrence.byDay }, { freq: "weekly", byDay: [2] });
  } finally {
    await page.context().close();
  }
});

test("a link, repeat, details or friends edited by hand survive more typing", { timeout: 120_000 }, async () => {
  const page = await openPlan(390, 844, ["Max", "Tim"]);
  try {
    await page.locator("#sheet-note").fill(EXAMPLE);
    await page.locator("#plan-card-place", { hasText: "luigis" }).waitFor();
    await page.locator("#plan-row-link").click();
    await page.locator("#sheet-link").fill("https://mine.example");
    await page.locator("#plan-row-description").click();
    await page.locator("#sheet-description").fill("Mine");
    await page.locator("#plan-row-repeat").click();
    await page.locator("#plan-repeat").selectOption("daily");
    await page.locator("#plan-row-who").click();
    await page.locator(".invite-picks .invite-pick-x").first().click();
    await page.locator("#sheet-note").fill("Tacos every friday 8pm at luigis. Other words https://other.example with max");
    await page.locator("#plan-card-place", { hasText: "luigis" }).waitFor();
    assert.equal(await page.locator("#sheet-link").inputValue(), "https://mine.example");
    assert.equal(await page.locator("#sheet-description").inputValue(), "Mine");
    assert.equal(await page.locator("#plan-repeat").inputValue(), "daily");
    assert.deepEqual(await page.locator("#plan-row-who .invite-pick-name").allInnerTexts(), ["Tim"], "friends the host removed or kept by hand stay as they are");
    await shot(page, "by-hand");
  } finally {
    await page.context().close();
  }
});

/** The contrast ratio of two CSS colours, as the page computes them. */
const contrast = (page: Page, foreground: string, background: string) => page.evaluate(([fg, bg]) => {
  const channels = (color: string) => (color.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
  const lum = (color: string) => {
    const [r, g, b] = channels(color).map((c) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [hi, lo] = [lum(fg), lum(bg)].sort((a, b) => b - a);
  return (hi + 0.05) / (lo + 0.05);
}, [foreground, background]);

test("the field colours read in the dark and light theme", { timeout: 180_000 }, async () => {
  for (const scheme of ["dark", "light"] as const) {
    const page = await openPlan(390, 844, ["Max", "Tim"]);
    try {
      await page.emulateMedia({ colorScheme: scheme });
      await page.locator("#sheet-note").fill(EXAMPLE);
      await page.locator("#plan-card-place", { hasText: "luigis" }).waitFor();
      const list = await page.locator(".plan-rows").evaluate((node) => getComputedStyle(node).backgroundColor);
      for (const field of FIELDS) {
        const label = await page.locator(`.prow[data-f="${field}"] .prow-label`).first().evaluate((node) => getComputedStyle(node).color);
        const ratio = await contrast(page, label, list);
        assert.ok(ratio >= 4.5, `${scheme}: the ${field} label ${label} on ${list} has contrast ${ratio.toFixed(2)}`);
        const dot = await page.locator(`.prow[data-f="${field}"] .prow-dot`).first().evaluate((node) => getComputedStyle(node).backgroundColor);
        assert.ok((await contrast(page, dot, list)) >= 3, `${scheme}: the ${field} dot is visible`);
      }
      const hint = await page.locator("#plan-row-repeat .prow-value").evaluate((node) => getComputedStyle(node).color);
      assert.ok((await contrast(page, hint, list)) >= 3, `${scheme}: a value reads`);
      await shot(page, `colours-${scheme}`);
    } finally {
      await page.context().close();
    }
  }
});
