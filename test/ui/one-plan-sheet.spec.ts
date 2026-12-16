import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import type { Page } from "playwright-core";
import { addDays, isoDate } from "../../src/lib/time.js";
import { skipWhatsNew } from "./whats-new-seen.js";
import { UA as CHROME_UA, useHangry } from "./harness.js";
import { testEmail } from "../http.js";

const TZ = "Europe/Berlin";
const SHOT_DIR = path.resolve("test/ui/screenshots/one-plan-sheet");
const ORB = "Let friends know you're free now";
const SIZES = [[320, 568], [360, 640], [412, 915]];

const hangry = useHangry({ tz: TZ });
let seq = 0;

async function call(method: string, pathname: string, token?: string, body?: unknown) {
  const response = await fetch(`${hangry.baseUrl}${pathname}`, {
    method,
    headers: {
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${method} ${pathname} -> ${response.status} ${text}`);
  return text ? JSON.parse(text) : null;
}

/** Fake auth: a user made over the API, in a fresh circle. */
async function user() {
  seq += 1;
  const me = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: `Mia${seq}` });
  const { circle } = await call("POST", "/api/circles", me.token, { name: `One sheet ${seq}` });
  return { token: me.token as string, circleId: circle.id as string };
}

async function phone(who: { token: string; circleId: string }, width: number, height: number) {
  const context = await hangry.browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, userAgent: CHROME_UA, timezoneId: TZ });
  await skipWhatsNew(context);
  await context.addInitScript(([value, circle]) => {
    localStorage.setItem("fn_install_later", String(Date.now()));
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_circle", circle);
  }, [who.token, who.circleId]);
  await context.route("**/api/geocode?**", (route) => route.fulfill({ json: { results: [], place: "", area: "" } }));
  await context.route(/arcgisonline|tile\.openstreetmap|basemaps\.cartocdn/, (route) => route.abort());
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  return { page, errors };
}

async function openSheet(page: Page) {
  await page.goto(hangry.baseUrl);
  const later = page.locator(".sheet button.btn.ghost", { hasText: "Not now" });
  if (await later.waitFor({ timeout: 1500 }).then(() => true).catch(() => false)) await later.click();
  await page.getByRole("button", { name: ORB }).click();
  await page.locator("form.sheet #sheet-note").waitFor();
}

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

/** Types the text; the card under it fills live. */
async function typeCard(page: Page, text: string) {
  await page.locator("#sheet-note").fill(text);
  await page.locator("#plan-card").waitFor();
}

const posted = (page: Page, url: string) => page.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith(url));

test("the red orb opens the New plan sheet without tabs", { timeout: 90_000 }, async () => {
  const who = await user();
  for (const [width, height] of SIZES) {
    const { page, errors } = await phone(who, width, height);
    try {
      await openSheet(page);
      assert.equal((await page.locator("form.sheet h2").innerText()).trim(), "New plan");
      assert.equal((await page.locator("form.sheet .plan-intro").innerText()).trim(), "Type it like you would text it.");
      assert.equal(await page.locator("#sheet-tab-now, #sheet-tab-plan").count(), 0, "no tabs");
      assert.equal(await page.getByRole("tab").count(), 0);
      await page.locator("#plan-help").waitFor();
      await shot(page, `sheet-${width}`);
      assert.deepEqual(errors, []);
    } finally {
      await page.context().close();
    }
  }
});

test("a typed later time makes a scheduled plan", { timeout: 90_000 }, async () => {
  const who = await user();
  const { page, errors } = await phone(who, 360, 740);
  try {
    // Before 19:00 use today 20:00. From 19:00 to 21:59 a 20:00 start is too close or past, so use today 23:30.
    // From 22:00 even 23:30 today is too close, so use tomorrow 20:00.
    const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", hourCycle: "h23" }).format(Date.now()));
    const tomorrow = hour >= 22;
    const time = hour >= 19 && hour < 22 ? "23:30" : "20:00";
    const day = tomorrow ? "morgen" : "heute";
    const date = addDays(isoDate(Date.now(), TZ), tomorrow ? 1 : 0);
    await openSheet(page);
    await typeCard(page, `Kino ${day} ${time} Delphi`);
    const when = (await page.locator("#plan-card-when").innerText()).trim();
    assert.match(when, new RegExp(`^[A-Z][a-z]{2} \\d{1,2} [A-Z][a-z]{2} \\u00b7 ${time}$`));
    await expect(page.locator("#plan-card-title")).toHaveValue("Kino Delphi");
    await shot(page, "later-card");
    let socials = 0;
    page.on("request", (request) => { if (request.method() === "POST" && request.url().endsWith("/api/socials")) socials += 1; });
    const created = posted(page, "/api/plans");
    await page.locator("form.sheet").getByRole("button", { name: "Add plan", exact: true }).click();
    const response = await created;
    assert.equal(response.status(), 201);
    const body = response.request().postDataJSON();
    assert.equal(body.note, "Kino Delphi");
    assert.equal(body.date, date);
    assert.equal(body.time, time);
    await page.locator("form.sheet").waitFor({ state: "detached" });
    assert.equal(socials, 0);
    assert.deepEqual(errors, []);
  } finally {
    await page.context().close();
  }
});

test("no time typed makes a now plan that posts a social", { timeout: 90_000 }, async () => {
  const who = await user();
  const { page, errors } = await phone(who, 360, 740);
  try {
    await openSheet(page);
    await typeCard(page, "Pizza");
    assert.equal((await page.locator("#plan-card-when").innerText()).trim(), "Now");
    await shot(page, "now-card");
    let plans = 0;
    page.on("request", (request) => { if (request.method() === "POST" && request.url().endsWith("/api/plans")) plans += 1; });
    const created = posted(page, "/api/socials");
    await page.locator("form.sheet").getByRole("button", { name: "Add plan", exact: true }).click();
    const response = await created;
    assert.ok(response.ok());
    const body = response.request().postDataJSON();
    assert.equal(body.note, "Pizza");
    assert.equal(body.startsAt, null);
    await page.locator("form.sheet").waitFor({ state: "detached" });
    await page.locator(".card-now").getByRole("heading", { name: "Pizza" }).waitFor();
    assert.equal(plans, 0);
    assert.deepEqual(errors, []);
  } finally {
    await page.context().close();
  }
});

test("a now plan still needs a title", { timeout: 60_000 }, async () => {
  const who = await user();
  const { page } = await phone(who, 360, 740);
  try {
    await openSheet(page);
    await typeCard(page, "Pizza");
    await page.locator("#plan-card-title").fill("");
    await page.locator("form.sheet").getByRole("button", { name: "Add plan", exact: true }).click();
    await page.getByText("Name your plan first").waitFor();
  } finally {
    await page.context().close();
  }
});

test("the (?) explains how the text is read", { timeout: 90_000 }, async () => {
  const who = await user();
  for (const [width, height] of SIZES) {
    const { page, errors } = await phone(who, width, height);
    try {
      await openSheet(page);
      const help = page.locator("#plan-help");
      assert.equal(await help.getAttribute("aria-label"), "How does this work?");
      assert.equal(await page.locator("#plan-help-panel").count(), 0);
      await help.click();
      const panel = page.locator("#plan-help-panel");
      await panel.waitFor();
      const text = await panel.innerText();
      for (const word of ["heute", "morgen", "20 Uhr", "8pm", "24.12.", "at, @", "now"]) assert.ok(text.includes(word), word);
      await shot(page, `help-${width}`);
      await help.click();
      await panel.waitFor({ state: "detached" });
      assert.deepEqual(errors, []);
    } finally {
      await page.context().close();
    }
  }
});
