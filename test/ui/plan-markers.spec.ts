import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { skipWhatsNew } from "./whats-new-seen.js";
import { SIZES, UA, dismissPaymentReminder, useHangry } from "./harness.js";
import { testEmail } from "../http.js";

// The New plan text field reads "in" as a place, quotes as the title and a new line as the description. Fake data only.
// Screenshots go to test/ui/screenshots/plan-markers (gitignored).
const SHOT_DIR = path.resolve("test/ui/screenshots/plan-markers");
const hangry = useHangry({ tz: "UTC" });
const { call } = hangry;

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

/** A phone signed in as Hana with the New plan sheet open. */
async function openPlan(width: number, height: number) {
  const host = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Hana" });
  const { circle } = await call("POST", "/api/circles", host.token, { name: "Markers" });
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

test("in marks the place", { timeout: 120_000 }, async () => {
  for (const [width, height] of SIZES) {
    const page = await openPlan(width, height);
    try {
      await page.locator("#sheet-note").pressSequentially("dinner tomorrow 7 in Stuttgart");
      await page.locator("#plan-card-place", { hasText: "Stuttgart" }).waitFor();
      assert.equal(await page.locator("#plan-card-title").inputValue(), "dinner");
      assert.equal((await page.locator("#plan-card-place").innerText()).trim(), "Stuttgart");
      await shot(page, `in-place-${width}`);
    } finally {
      await page.context().close();
    }
  }
});

test("quotes set the title and a new line starts the description", { timeout: 120_000 }, async () => {
  for (const [width, height] of SIZES) {
    const page = await openPlan(width, height);
    try {
      const note = page.locator("#sheet-note");
      await note.pressSequentially("\"tacos night\" tomorrow 7 at luigis");
      await note.press("Enter");
      await note.pressSequentially("Bring cash, we split the bill");
      await page.locator("#plan-card-place", { hasText: "luigis" }).waitFor();
      await page.locator("#plan-row-description", { hasText: "Bring cash" }).waitFor();
      assert.equal(await page.locator("#plan-card-title").inputValue(), "tacos night");
      assert.equal((await page.locator("#plan-card-place").innerText()).trim(), "luigis");
      assert.match(await page.locator("#plan-row-description").innerText(), /Bring cash, we split the bill/);
      assert.equal(await note.inputValue(), "\"tacos night\" tomorrow 7 at luigis\nBring cash, we split the bill", "Enter added a line");
      assert.ok((await page.locator("#plan-mirror").innerText()).includes("\n"), "the highlight layer shows the line break");
      await shot(page, `quotes-description-${width}`);
    } finally {
      await page.context().close();
    }
  }
});
