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

/** A phone signed in as Hana with the New plan sheet open. */
async function openPlan(width: number, height: number) {
  const host = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Hana" });
  const { circle } = await call("POST", "/api/circles", host.token, { name: "Fields" });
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
