import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { skipWhatsNew } from "./whats-new-seen.js";
import { openWhenEditor, submitPlan } from "./plan-sheet.js";
import { UA as CHROME_UA, useHangry } from "./harness.js";
import { testEmail } from "../http.js";

const TZ = "Europe/Berlin";
const SHOT_DIR = path.resolve("test/ui/screenshots/free-now-tabs");
const ORB = "Let friends know you're free now";
const SIZES = [[320, 568], [360, 640], [412, 915]] as const;

const hangry = useHangry({ tz: TZ });
const { call } = hangry;
let seq = 0;

/** Fake user over the API, in a fresh circle. */
async function user() {
  seq += 1;
  const me = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: `Tabby${seq}` });
  const { circle } = await call("POST", "/api/circles", me.token, { name: `Tabs ${seq}` });
  return { token: me.token as string, circleId: circle.id as string };
}

async function open(who: { token: string; circleId: string }, width: number, height: number) {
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
  await page.goto(hangry.baseUrl);
  const later = page.locator(".sheet button.btn.ghost", { hasText: "Not now" });
  if (await later.waitFor({ timeout: 1500 }).then(() => true).catch(() => false)) await later.click();
  await page.getByRole("button", { name: ORB }).click();
  await page.locator("form.sheet").waitFor();
  return { page, errors };
}

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

test("the sheet is titled New plan, has no tabs, and keeps what was typed", { timeout: 120_000 }, async () => {
  const who = await user();
  for (const [width, height] of SIZES) {
    const { page, errors } = await open(who, width, height);
    try {
      const sheet = page.locator("form.sheet");
      assert.equal((await sheet.locator(".sheet-head h2").first().innerText()).trim(), "New plan");
      assert.equal(await sheet.locator("[role=tablist], [role=tab]").count(), 0);
      assert.equal(await page.locator("#sheet-tab-now, #sheet-tab-plan").count(), 0);
      assert.equal(await page.getByRole("button", { name: "Plan for another day" }).count(), 0);
      assert.equal(await page.locator("#plan-step-nav").count(), 0, "no stepper back button");
      assert.equal(await page.getByRole("button", { name: "I'm free now instead" }).count(), 0);
      await sheet.locator("#sheet-note").fill("Kept note");
      await sheet.locator("#sheet-note").press("Enter");
      await page.locator("#plan-card").waitFor();
      assert.equal(await page.locator("#plan-card-title").inputValue(), "Kept note");
      await shot(page, `one-sheet-${width}`);
      assert.deepEqual(errors, []);
    } finally {
      await page.context().close();
    }
  }
});

test("a now plan goes live, the orb then opens Free now to update or end, and a later plan is added after", { timeout: 120_000 }, async () => {
  const who = await user();
  const { page, errors } = await open(who, 360, 740);
  try {
    await page.locator("#sheet-note").fill("Coffee run");
    const social = page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith("/api/socials"));
    await page.locator(".sheet-dock").getByRole("button", { name: "Add plan", exact: true }).click();
    assert.ok((await social).ok());
    await page.locator("form.sheet").waitFor({ state: "detached" });
    await page.locator(".card-now").getByRole("heading", { name: "Coffee run" }).waitFor();
    await shot(page, "home-free-now");

    await page.getByRole("button", { name: ORB }).click();
    const live = page.locator("form.sheet");
    assert.equal((await live.locator(".sheet-head h2").first().innerText()).trim(), "Free now");
    await live.getByRole("button", { name: "Update", exact: true }).waitFor();
    await live.getByRole("button", { name: "End", exact: true }).click();
    await page.locator(".sheet-confirm").getByRole("button", { name: "End", exact: true }).click();
    await page.locator(".card-now:not(.card-ended)").waitFor({ state: "detached" });

    await page.getByRole("button", { name: ORB }).click();
    await page.locator("#sheet-note").fill("Lake day");
    await openWhenEditor(page);
    await page.locator("#plan-time").fill("11:15");
    await shot(page, "plan-tab-filled");
    const plan = page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith("/api/plans"));
    await submitPlan(page);
    assert.equal((await plan).status(), 201);
    await page.locator("form.sheet").waitFor({ state: "detached" });
    await page.locator(".card-plan").getByRole("heading", { name: "Lake day" }).waitFor();
    await shot(page, "home-plan-added");
    assert.deepEqual(errors, []);
  } finally {
    await page.context().close();
  }
});
