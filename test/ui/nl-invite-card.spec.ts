import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { addDays, isoDate } from "../../src/lib/time.js";
import { whenLine } from "../../public/js/plans/invite-card-logic.js";
import { skipWhatsNew } from "./whats-new-seen.js";
import { openChipField, pickPerson } from "./plan-sheet.js";
import { SIZES, UA, dismissPaymentReminder, useHangry } from "./harness.js";
import { testEmail } from "../http.js";

// The New plan sheet: a text field that highlights what it understood, then a plan card and the More rows. Fake people only.
// Screenshots go to test/ui/screenshots/nl-plan-sheet (gitignored).
const SHOT_DIR = path.resolve("test/ui/screenshots/nl-plan-sheet");
const TZ = "UTC";
const hangry = useHangry({ tz: TZ });
const { call } = hangry;
const TACOS = "tacos tomorrow 7 at luigi's";

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

const today = () => isoDate(Date.now(), TZ);
const tomorrow = () => addDays(today(), 1);

/** The next Friday from today, today included. */
function nextFriday(): string {
  const weekday = new Date(`${today()}T00:00:00Z`).getUTCDay();
  return addDays(today(), (5 - weekday + 7) % 7);
}

/** A phone signed in as Hana, host of the circle "Cards", with `friends` joined to it. `busy()` is what the availability route answers. */
async function signedIn(width: number, height: number, friends: string[] = [], busy: () => string[] = () => []) {
  const host = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Hana" });
  const { circle } = await call("POST", "/api/circles", host.token, { name: "Cards" });
  const ids = new Map<string, string>();
  for (const name of friends) ids.set(name, (await call("POST", "/api/auth/start", undefined, { email: testEmail(), name, code: circle.inviteCode })).user.id);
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
  await context.route(/\/api\/circles\/availability/, (route) => route.fulfill({ json: { people: busy().map((name) => ({ id: ids.get(name), state: "busy" })) } }));
  const page = await context.newPage();
  await page.goto(hangry.baseUrl);
  await page.getByRole("heading", { name: "Now", exact: true, level: 1 }).waitFor();
  await dismissPaymentReminder(page);
  return { page, token: host.token };
}

/** Red orb, then the Plan for later tab: the plan sheet with nothing typed. */
async function openPlan(page: Page) {
  await page.getByRole("button", { name: "Let friends know you're free now" }).click();
  await page.locator("#sheet-tab-plan").click();
  await page.locator("form.sheet #sheet-note").waitFor();
}

/** Types the text and shows the card with Enter. */
async function toCard(page: Page, text: string) {
  await page.locator("#sheet-note").fill(text);
  await page.locator("#sheet-note").press("Enter");
  await page.locator("#plan-card").waitFor();
}

async function card(page: Page) {
  return {
    title: await page.locator("#plan-card-title").inputValue(),
    when: (await page.locator("#plan-card-when").innerText()).trim(),
    place: (await page.locator("#plan-card-place").innerText()).trim(),
  };
}

async function assertTapTargets(page: Page, ids: string[]) {
  for (const id of ids) {
    const box = await page.locator(id).boundingBox();
    assert.ok(box && box.height >= 43.5 && box.width >= 43.5, `${id} is at least 44px: ${box?.width}x${box?.height}`);
  }
}

const marks = (page: Page, kind: string) => page.locator(`#plan-mirror mark.hl-${kind}`).allInnerTexts().then((list) => list.map((item) => item.trim()));

test("typing highlights the day, time and place inside the text", { timeout: 180_000 }, async () => {
  for (const [width, height] of SIZES) {
    const { page } = await signedIn(width, height);
    try {
      await openPlan(page);
      await page.getByRole("heading", { name: "New plan", exact: true }).waitFor();
      await page.locator("form.sheet").getByText("Type it like you would text it.").waitFor();
      assert.equal(await page.locator("#sheet-note").getAttribute("placeholder"), TACOS);
      assert.equal(await page.locator("#plan-hint").count(), 0, "no hint before anything parsed");
      assert.equal(await page.locator("#sheet-note").evaluate((node) => node.tagName), "TEXTAREA");

      await page.locator("#sheet-note").fill(TACOS);
      assert.deepEqual(await marks(page, "date"), ["tomorrow"]);
      assert.deepEqual(await marks(page, "time"), ["7"]);
      assert.deepEqual(await marks(page, "place"), ["at luigi's"]);
      const paint = await page.evaluate(() => {
        const color = (selector: string) => getComputedStyle(document.querySelector(selector)!).backgroundColor;
        return { date: color("#plan-mirror .hl-date"), place: color("#plan-mirror .hl-place"), text: getComputedStyle(document.getElementById("sheet-note")!).color };
      });
      assert.notEqual(paint.date, "rgba(0, 0, 0, 0)", "the day is painted");
      assert.notEqual(paint.place, paint.date, "the place is blue, the day is pink");
      assert.equal(paint.text, "rgba(0, 0, 0, 0)", "the field text is transparent over the mirror");
      assert.equal(await page.locator("#plan-hint").innerText(), "\u2726 Got it. Tap to change");
      await assertTapTargets(page, ["#plan-hint"]);
      await shot(page, `typing-${width}`);

      await page.locator("#sheet-note").fill("board games");
      assert.equal(await page.locator("#plan-hint").count(), 0, "nothing parsed, no hint");
      await page.locator("#sheet-note").fill("Kino Freitag 20 Uhr im Delphi");
      assert.deepEqual(await marks(page, "place"), ["im Delphi"]);
      assert.equal(await page.locator("#sheet-note").inputValue(), "Kino Freitag 20 Uhr im Delphi");
    } finally {
      await page.context().close();
    }
  }
});

test("Enter, the hint and leaving the field show the plan card", { timeout: 180_000 }, async () => {
  const cardIds = ["#plan-card-title", "#plan-card-edit-when", "#plan-card-place", "#plan-chip-category", "#plan-card-photo"];
  for (const [width, height] of SIZES) {
    const { page } = await signedIn(width, height);
    try {
      await openPlan(page);
      await page.locator("#sheet-note").press("Enter");
      assert.equal(await page.locator("#plan-card").count(), 0, "Enter on an empty text shows nothing");

      await toCard(page, TACOS);
      assert.equal(await page.locator("#sheet-note").count(), 0, "the card replaces the text field");
      assert.deepEqual(await card(page), { title: "tacos", when: whenLine(tomorrow(), "19:00"), place: "luigi's" });
      assert.match(await page.locator("#plan-card-when").innerText(), /^[A-Z][a-z]{2} \d{1,2} [A-Z][a-z]{2} \u00b7 19:00$/);
      assert.match(await page.locator("#plan-chip-category").innerText(), /\u2304/, "the category pill has a dropdown mark");
      await assertTapTargets(page, cardIds);
      const gradient = await page.locator("#plan-card").evaluate((node) => getComputedStyle(node).backgroundImage);
      assert.match(gradient, /linear-gradient/);
      const title = await page.locator("#plan-card-title").evaluate((node) => { const s = getComputedStyle(node); return { bg: s.backgroundColor, pad: s.paddingLeft, radius: s.borderTopLeftRadius, color: s.color }; });
      assert.deepEqual(title, { bg: "rgba(0, 0, 0, 0)", pad: "0px", radius: "0px", color: "rgb(255, 255, 255)" }, "the title is plain white text on the card");
      assert.equal(await page.locator("#plan-card .plan-row-glyph svg, #plan-card .plan-camera svg").count(), 3, "calendar, pin and camera are line icons");
      await page.getByRole("button", { name: "Edit place", exact: true }).click();
      await page.locator("#where-query").waitFor();
      await page.getByRole("button", { name: "Edit place", exact: true }).click();
      await page.locator("#where-query").waitFor({ state: "detached" });
      await shot(page, `card-${width}`);

      await page.locator("#sheet-tab-plan").click();
      assert.equal(await page.locator("#sheet-note").inputValue(), TACOS, "tapping the active Plan for later tab goes back to the full text");
      await page.locator("#plan-hint").click();
      await page.locator("#plan-card").waitFor();

      await page.locator("#sheet-tab-plan").click();
      await page.locator("form.sheet h2").click();
      await page.locator("#plan-card").waitFor();
      assert.equal(await page.locator("#plan-card-title").inputValue(), "tacos", "leaving the field shows the card");

      await page.locator("#plan-card-title").fill("Taco night");
      await page.locator("#plan-card-title").click();
      assert.equal(await page.locator("#plan-card-title").inputValue(), "Taco night", "the title is editable and a tap into it stays on the card");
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
      await page.locator("#sheet-note").fill(TACOS);
      await shot(page, `typing-${scheme}`);
      await toCard(page, TACOS);
      assert.equal((await card(page)).title, "tacos");
      await shot(page, `card-${scheme}`);
    } finally {
      await page.context().close();
    }
  }
});

test("the When editor changes the day and time, and a hand edit survives more typing", { timeout: 120_000 }, async () => {
  const { page } = await signedIn(390, 844);
  try {
    await openPlan(page);
    await toCard(page, TACOS);
    assert.equal(await page.locator("#plan-date").count(), 0, "the editor starts closed");
    await page.locator("#plan-card-edit-when").click();
    assert.equal(await page.locator("#plan-date").inputValue(), tomorrow());
    assert.equal(await page.locator("#plan-time").inputValue(), "19:00");
    await page.locator("#free-end-time").waitFor();
    const later = addDays(today(), 5);
    await page.locator("#plan-date").fill(later);
    await page.locator("#plan-time").fill("21:15");
    assert.equal((await card(page)).when, whenLine(later, "21:15"));
    await openChipField(page, "place");
    await page.locator("#where-query").fill("Delphi");
    assert.equal((await card(page)).place, "Delphi", "the card follows the place picker as it is typed in");
    await shot(page, "when-editor");

    await page.locator("#sheet-tab-plan").click();
    await page.locator("#sheet-note").fill("pizza friday 9 at somewhere");
    await page.locator("#sheet-note").press("Enter");
    assert.deepEqual(await card(page), { title: "pizza", when: whenLine(later, "21:15"), place: "Delphi" });

    await page.locator("#plan-any-time").click();
    assert.equal((await card(page)).when, whenLine(later, ""), "Any time drops the time");
    await page.locator("#sheet-tab-plan").click();
    await page.locator("#sheet-note").fill("pizza friday 9 at somewhere else");
    await page.locator("#sheet-note").press("Enter");
    assert.equal((await card(page)).when, whenLine(later, ""), "Any time stays after more typing");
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
    await toCard(page, "tacos at luigi's");
    assert.equal((await card(page)).when, "Pick a day");
    const add = page.locator(".sheet-dock").getByRole("button", { name: "Add plan", exact: true });
    await add.click();
    await page.locator(".toast", { hasText: "Pick a date from today on." }).waitFor();
    await page.locator("#plan-card-edit-when").click();
    assert.equal(await page.locator("#plan-date").inputValue(), "", "no date is guessed from nothing");
    await page.locator("#plan-date").fill(addDays(today(), -2));
    assert.equal((await card(page)).when, "Pick a day", "a past day does not count");
    await add.click();
    await page.locator(".toast", { hasText: "Pick a date from today on." }).waitFor();

    await page.locator("#plan-date").fill(addDays(today(), 2));
    await page.locator("#plan-card-title").fill("");
    await add.click();
    await page.locator("#plan-name-error").waitFor();
    assert.equal(posted, false);
  } finally {
    await page.context().close();
  }
});

test("a busy friend is one amber line under the text and under the card", { timeout: 180_000 }, async () => {
  let busy: string[] = [];
  const { page } = await signedIn(390, 844, ["Ben", "Clara", "Dana"], () => busy);
  try {
    await openPlan(page);
    const line = page.locator(".busy-at-plan");
    const cases: Array<[string, string[], string]> = [
      ["tacos tomorrow 7 at luigi's", ["Ben", "Clara", "Dana"], "Ben, Clara and Dana are busy at 19:00"],
      ["tacos tomorrow 8 at luigi's", ["Ben", "Clara"], "Ben and Clara are busy at 20:00"],
      ["tacos tomorrow 9 at luigi's", ["Ben"], "Ben is busy at 21:00"],
    ];
    for (const [text, names, want] of cases) {
      busy = names;
      await page.locator("#sheet-note").fill(text);
      await line.filter({ hasText: want }).waitFor();
    }
    assert.equal(await line.locator(".icon svg").count(), 1, "a clock icon");
    const typingBox = await line.boundingBox();
    const fieldBox = await page.locator(".plan-field").boundingBox();
    assert.ok(typingBox && fieldBox && typingBox.y >= fieldBox.y + fieldBox.height - 1, "the line is below the text field");
    await shot(page, "busy-typing");

    await page.locator("#sheet-note").press("Enter");
    await page.locator("#plan-card").waitFor();
    await line.filter({ hasText: "Ben is busy at 21:00" }).waitFor();
    const cardBox = await page.locator("#plan-card").boundingBox();
    const cardLine = await line.boundingBox();
    assert.ok(cardBox && cardLine && cardLine.y >= cardBox.y + cardBox.height - 1, "the line is below the card");
    await shot(page, "busy-card");

    busy = [];
    await page.locator("#sheet-tab-plan").click();
    await page.locator("#sheet-note").fill("tacos tomorrow 10 at luigi's");
    await page.waitForTimeout(600);
    assert.equal(await line.count(), 0, "nobody busy, no line");
  } finally {
    await page.context().close();
  }
});

test("More is a grouped list of rows with their values, each opening its editor", { timeout: 180_000 }, async () => {
  for (const [width, height] of SIZES) {
    const { page } = await signedIn(width, height, ["Ben"]);
    try {
      await openPlan(page);
      await toCard(page, TACOS);
      const row = (key: string) => page.locator(`#plan-row-${key}`);
      const rows: Array<[string, string, string]> = [["description", "Description", "Add"], ["link", "Link", "Add"], ["repeat", "Repeat", "Never"], ["who", "Who can see", "Cards"]];
      for (const [key, label, value] of rows) {
        assert.equal(await row(key).locator(".more-row-label").innerText(), label);
        assert.equal(await row(key).locator(".more-row-value").innerText(), value);
        assert.equal(await row(key).locator(".more-row-icon").count(), 1, `${label} has an icon`);
        assert.equal(await row(key).locator(".more-row-icon svg").count(), 1, `${label} has a line icon`);
        assert.equal(await row(key).locator(":scope > .icon svg").count(), 1, `${label} has a chevron`);
      }
      await assertTapTargets(page, rows.map(([key]) => `#plan-row-${key}`));
      assert.equal(await page.locator(".more-list").getByText("Share my location").count(), 1, "the location toggle is the last row of the list");
      assert.equal(await page.locator("form.sheet .pchip").count(), 0, "no chips");
      await shot(page, `more-${width}`);

      await row("description").click();
      await page.locator("#sheet-description").fill("Bring cash");
      await row("description").click();
      assert.equal(await page.locator("#sheet-description").count(), 0, "the second tap closes the editor");
      assert.equal(await row("description").locator(".more-row-value").innerText(), "Bring cash");

      await row("link").click();
      await page.locator("#sheet-link").fill("https://luigis.example/menu");
      await row("link").click();
      assert.equal(await row("link").locator(".more-row-value").innerText(), "luigis.example");

      await row("repeat").click();
      await page.locator("#plan-repeat").selectOption("daily");
      await row("repeat").click();
      assert.equal(await row("repeat").locator(".more-row-value").innerText(), "Every day");

      await row("who").click();
      await page.locator(".invite-field").waitFor();
      await pickPerson(page.locator("form.sheet"), "Be", "Ben");
      await shot(page, `more-open-${width}`);
      await row("who").click();
      assert.equal(await row("who").locator(".more-row-value").innerText(), "1 person");
    } finally {
      await page.context().close();
    }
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
      if (!["INPUT", "TEXTAREA"].includes(node.tagName) && getComputedStyle(node).textOverflow !== "ellipsis" && node.scrollWidth > node.clientWidth + 1 && getComputedStyle(node).display !== "inline") out.push(`${node.tagName}.${node.className}#${node.id} scrolls ${node.scrollWidth} > ${node.clientWidth}`);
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
      assert.deepEqual(await tooWide(page), [], `long text at ${width}`);
      await shot(page, `long-typing-${width}`);
      await page.locator("#sheet-note").press("Enter");
      await page.locator("#plan-card").waitFor();
      for (const key of ["description", "link", "repeat", "who"]) await page.locator(`#plan-row-${key}`).click();
      await page.locator("#plan-card-edit-when").click();
      await page.locator("#sheet-description").fill("x".repeat(200));
      assert.deepEqual(await tooWide(page), [], `long card at ${width}`);
      await shot(page, `long-card-${width}`);
    } finally {
      await page.context().close();
    }
  }
});

test("send from the typing state: a tap on Add plan is not swallowed by leaving the field", { timeout: 180_000 }, async () => {
  const { page, token } = await signedIn(390, 844);
  try {
    await openPlan(page);
    await page.locator("#sheet-note").fill(TACOS);
    await page.locator("#sheet-note").focus();
    const created = page.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith("/api/plans"));
    await page.locator(".sheet-dock").getByRole("button", { name: "Add plan", exact: true }).click();
    const posted = (await created).request().postDataJSON();
    assert.equal(posted.note, "tacos", "the parsed title is sent, not the raw text");
    assert.equal(posted.date, tomorrow());
    assert.equal(posted.time, "19:00");
    assert.equal(posted.place, "luigi's");
    await page.locator(".card-plan").getByRole("heading", { name: "tacos" }).waitFor();
    await shot(page, "on-home");
    const plan = (await call("GET", "/api/plans", token)).plans.find((item: { note: string }) => item.note === "tacos");
    assert.equal(plan.forDate, tomorrow());
  } finally {
    await page.context().close();
  }
});

test("edit the title and a row on the card, send, and see the plan on home", { timeout: 180_000 }, async () => {
  const friday = nextFriday();
  const { page, token } = await signedIn(390, 844);
  try {
    await openPlan(page);
    await toCard(page, "Kino: Dune 3 Freitag 20 Uhr im Delphi");
    assert.deepEqual(await card(page), { title: "Kino: Dune 3", when: whenLine(friday, "20:00"), place: "Delphi" });
    await page.locator("#plan-card-title").fill("Kino: Dune 3 (OV)");
    await page.locator("#plan-row-description").click();
    await page.locator("#sheet-description").fill("Bring cash");
    await shot(page, "before-send");

    const created = page.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith("/api/plans"));
    await page.locator(".sheet-dock").getByRole("button", { name: "Add plan", exact: true }).click();
    const posted = (await created).request().postDataJSON();
    assert.equal(posted.note, "Kino: Dune 3 (OV)");
    assert.equal(posted.date, friday);
    assert.equal(posted.time, "20:00");
    assert.equal(posted.place, "Delphi");
    assert.equal(posted.description, "Bring cash");
    await page.locator(".card-plan").getByRole("heading", { name: "Kino: Dune 3 (OV)" }).waitFor();
    const plan = (await call("GET", "/api/plans", token)).plans.find((item: { note: string }) => item.note === "Kino: Dune 3 (OV)");
    assert.equal(plan.time, "20:00");
  } finally {
    await page.context().close();
  }
});
