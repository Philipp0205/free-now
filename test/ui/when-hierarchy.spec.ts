import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { addDays, isoDate, shortDate } from "../../src/lib/time.js";
import { skipWhatsNew } from "./whats-new-seen.js";
import { closeRow, openChipField, openPlanDetails, submitPlan } from "./plan-sheet.js";
import { UA as CHROME_UA, useHangry } from "./harness.js";
import { testEmail } from "../http.js";
const TZ = "Europe/Berlin";
const SHOT_DIR = path.resolve(process.env.WH_SHOT_DIR || "test/ui/screenshots/when-hierarchy");
const ORB = "Let friends know you're free now";
const VIEWPORTS = [
  { width: 320, height: 568, mobile: true },
  { width: 360, height: 640, mobile: true },
  { width: 412, height: 915, mobile: true },
  { width: 1280, height: 800, mobile: false },
] as const;

const hangry = useHangry({ tz: TZ });
const { call } = hangry;
let seq = 0;

/** Fake user over the API, in a fresh circle, so counts start at zero. */
async function user() {
  seq += 1;
  const me = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: `Wen${seq}` });
  const { circle } = await call("POST", "/api/circles", me.token, { name: `When ${seq}` });
  return { token: me.token as string, circleId: circle.id as string };
}

async function open(who: { token: string; circleId: string }, width = 360, height = 640, mobile = true, fixedTime?: Date) {
  const context = await hangry.browser.newContext({
    viewport: { width, height },
    isMobile: mobile,
    hasTouch: mobile,
    ...(mobile ? { userAgent: CHROME_UA } : {}),
    timezoneId: TZ,
  });
  await skipWhatsNew(context);
  await context.addInitScript(([value, circle]) => {
    localStorage.setItem("fn_install_later", String(Date.now()));
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_circle", circle);
  }, [who.token, who.circleId]);
  await context.route("**/api/geocode?**", (route) => route.fulfill({ json: { results: [], place: "", area: "" } }));
  await context.route(/arcgisonline|tile\.openstreetmap|basemaps\.cartocdn/, (route) => route.abort());
  const page = await context.newPage();
  if (fixedTime) await page.clock.install({ time: fixedTime });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.goto(hangry.baseUrl);
  const later = page.locator(".sheet button.btn.ghost", { hasText: "Not now" });
  if (await later.waitFor({ timeout: 1500 }).then(() => true).catch(() => false)) await later.click();
  await page.getByRole("button", { name: ORB }).click();
  await page.locator("form.sheet #sheet-note").waitFor();
  return { page, errors };
}

const helpButton = (page: Page) => page.locator("#plan-help");

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

/** The (?) sits in the pinned sheet head, inside the sheet and the window, above the scroll area, with the sheet scrolled to the top. */
async function helpPlacement(page: Page) {
  return page.evaluate(() => {
    const sheet = document.querySelector("form.sheet")!;
    const scroll = sheet.querySelector(".sheet-scroll") as HTMLElement;
    const button = sheet.querySelector("#plan-help")!;
    const box = button.getBoundingClientRect();
    const frame = sheet.getBoundingClientRect();
    const view = scroll.getBoundingClientRect();
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return {
      scrollTop: scroll.scrollTop,
      inView: box.top >= frame.top - 0.5 && box.bottom <= view.top + 0.5
        && box.left >= 0 && box.right <= window.innerWidth && box.bottom <= window.innerHeight,
      hit: Boolean(hit && (hit === button || button.contains(hit))),
    };
  });
}

test("one sheet, no tabs and no Now / Later choice, with a visible (?) at every size", { timeout: 120_000 }, async () => {
  const who = await user();
  for (const { width, height, mobile } of VIEWPORTS) {
    const { page, errors } = await open(who, width, height, mobile);
    try {
      assert.equal(await page.locator("form.sheet .segment[role=group]").count(), 0, `no Now / Later segment at ${width}`);
      assert.equal(await page.locator("#sheet-tab-now, #sheet-tab-plan").count(), 0, "no tabs");
      const placed = await helpPlacement(page);
      assert.equal(placed.scrollTop, 0, JSON.stringify(placed));
      assert.ok(placed.inView && placed.hit, `(?) visible without scrolling at ${width}x${height}: ${JSON.stringify(placed)}`);
      await shot(page, `default-${width}x${height}`);

      await openPlanDetails(page);
      await page.locator("#plan-date").waitFor();
      assert.equal(await page.getByRole("button", { name: "I'm free now instead" }).count(), 0);
      assert.equal((await page.locator(".sheet .plan-intro").innerText()).trim(), "Type a sentence like this and the fields fill in.");
      await shot(page, `date-path-${width}x${height}`);
      assert.deepEqual(errors, []);
    } finally {
      await page.context().close();
    }
  }
});

test("a name and no time posts a free post right away", { timeout: 60_000 }, async () => {
  const who = await user();
  const { page, errors } = await open(who);
  try {
    let planned = false;
    page.on("request", (request) => { if (request.method() === "POST" && request.url().endsWith("/api/plans")) planned = true; });
    await page.locator("#sheet-note").fill("Coffee now");
    const created = page.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith("/api/socials"));
    await page.locator(".sheet-dock").getByRole("button", { name: "Add plan", exact: true }).click();
    const response = await created;
    assert.ok(response.ok());
    assert.equal(response.request().postDataJSON().startsAt, null);
    await page.locator("form.sheet").waitFor({ state: "detached" });
    await page.locator(".card-now").getByRole("heading", { name: "Coffee now" }).waitFor();
    assert.equal(planned, false);
    assert.deepEqual(errors, []);
  } finally {
    await page.context().close();
  }
});

test("a time in the next hour, set with the When pencil, is still a now plan", { timeout: 60_000 }, async () => {
  const who = await user();
  const { page, errors } = await open(who);
  try {
    const clockOf = (ms: number) => new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(ms);
    const soon = isoDate(Date.now() + 20 * 60_000, TZ) === isoDate(Date.now(), TZ) ? Date.now() + 20 * 60_000 : Date.now();
    await page.locator("#sheet-note").fill("Beers soon");
    await openPlanDetails(page);
    await page.locator("#plan-time").fill(clockOf(soon));
    await closeRow(page, "#plan-card-edit-when");
    assert.equal((await page.locator("#plan-card-when").innerText()).trim(), "Now");
    const created = page.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith("/api/socials"));
    await page.locator(".sheet-dock").getByRole("button", { name: "Add plan", exact: true }).click();
    const response = await created;
    assert.ok(response.ok());
    assert.equal(response.request().postDataJSON().note, "Beers soon");
    assert.equal(response.request().postDataJSON().startsAt, null);
    await page.locator("form.sheet").waitFor({ state: "detached" });
    assert.deepEqual(errors, []);
  } finally {
    await page.context().close();
  }
});

test("a plan on a picked date and time is added as a plan", { timeout: 60_000 }, async () => {
  const who = await user();
  const { page, errors } = await open(who);
  try {
    const today = isoDate(Date.now(), TZ);
    const target = addDays(today, 9);
    await openPlanDetails(page);
    const date = page.locator("#plan-date");
    await date.waitFor();
    assert.equal(await date.getAttribute("min"), today);
    assert.equal(await date.getAttribute("max"), addDays(today, 365));
    await date.fill(target);
    await page.locator("#plan-time").fill("11:15");
    await closeRow(page, "#plan-card-edit-when");
    assert.equal((await page.locator("#plan-card-when").innerText()).trim(), `${shortDate(target, target)} \u00b7 11:15`);
    await page.locator("#plan-card-title").fill("Lake day");
    const created = page.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith("/api/plans"));
    await submitPlan(page);
    const response = await created;
    assert.equal(response.status(), 201);
    const posted = response.request().postDataJSON();
    assert.equal(posted.date, target);
    assert.equal(posted.time, "11:15");
    await page.locator("form.sheet").waitFor({ state: "detached" });
    await page.locator(".card-plan").getByRole("heading", { name: "Lake day" }).waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await page.context().close();
  }
});

test("a hand-set day decides: another day is a plan, back to today is now", { timeout: 60_000 }, async () => {
  const who = await user();
  for (const fixedTime of [undefined, new Date("2026-12-20T12:00:00Z")]) {
    const { page, errors } = await open(who, 360, 640, true, fixedTime);
    try {
      const today = isoDate(fixedTime?.getTime() ?? Date.now(), TZ);
      const target = addDays(today, 12);
      await page.locator("#sheet-note").fill("Hike");
      await openPlanDetails(page);
      await page.locator("#plan-date").fill(target);
      await closeRow(page, "#plan-card-edit-when");
      // The card's whenLine always omits the year, unlike the general dayLabel.
      assert.equal((await page.locator("#plan-card-when").innerText()).trim(), shortDate(target, target));
      await openPlanDetails(page);
      await page.locator("#plan-date").fill(today);
      await closeRow(page, "#plan-card-edit-when");
      assert.equal((await page.locator("#plan-card-when").innerText()).trim(), "Now");
      assert.deepEqual(errors, []);
    } finally {
      await page.context().close();
    }
  }
});

test("keyboard: Shift+Tab reaches the (?) with a visible focus ring, Enter and Space toggle the explanation", { timeout: 60_000 }, async () => {
  const who = await user();
  const { page, errors } = await open(who, 1280, 800, false);
  try {
    await page.locator("#sheet-note").focus();
    await page.keyboard.press("Shift+Tab");
    const focused = await page.evaluate(() => {
      const node = document.activeElement as HTMLElement;
      const style = getComputedStyle(node);
      return { id: node.id, outline: style.outlineStyle, width: style.outlineWidth };
    });
    assert.equal(focused.id, "plan-help", JSON.stringify(focused));
    assert.notEqual(focused.outline, "none", JSON.stringify(focused));
    await shot(page, "keyboard-focus-1280x800");
    await page.keyboard.press("Enter");
    await page.locator("#plan-help-panel").waitFor();
    await helpButton(page).focus();
    await page.keyboard.press("Space");
    await page.locator("#plan-help-panel").waitFor({ state: "detached" });
    assert.deepEqual(errors, []);
  } finally {
    await page.context().close();
  }
});

test("Enter in the place search on the date path does not add the plan", { timeout: 60_000 }, async () => {
  const who = await user();
  const { page, errors } = await open(who);
  try {
    const sent: string[] = [];
    page.on("request", (request) => {
      if (request.method() === "POST" && /\/api\/(plans|socials)$/.test(request.url())) sent.push(request.url());
    });
    await openPlanDetails(page);
    await page.locator("#plan-date").waitFor();
    await page.locator("#plan-card-title").fill("Picnic");
    await openChipField(page, "place");
    await page.locator("#where-query").fill("park");
    await page.locator("#where-query").press("Enter");
    await page.waitForTimeout(500);
    await page.locator("form.sheet").waitFor({ state: "visible" });
    assert.deepEqual(sent, []);
    const { plans } = await call("GET", "/api/plans", who.token);
    assert.equal(plans.length, 0);
    assert.deepEqual(errors, []);
  } finally {
    await page.context().close();
  }
});
