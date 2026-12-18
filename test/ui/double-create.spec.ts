import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import { skipWhatsNew } from "./whats-new-seen.js";
import { ensureDay, openPlanSheet, typePlan } from "./plan-sheet.js";
import { UA, dismissPaymentReminder, useHangry } from "./harness.js";
import { testEmail } from "../http.js";

const NOW = Date.parse("2026-11-10T11:00:00Z");
const SHOT_DIR = path.resolve("test/ui/screenshots/double-create");
const hangry = useHangry({ tz: "Europe/Berlin", now: () => NOW });
const { call } = hangry;

test("tapping Add plan twice while the first create is slow makes one plan", { timeout: 120_000 }, async () => {
  hangry.confirmEmails();
  const host = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Dana" });
  const { circle } = await call("POST", "/api/circles", host.token, { name: "Double" });
  const context = await hangry.browser.newContext({ viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true, userAgent: UA });
  await skipWhatsNew(context);
  await context.addInitScript(([value, id]) => {
    localStorage.setItem("fn_install_later", String(Date.now()));
    localStorage.setItem("fn_installed", "1");
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_circle", id);
  }, [host.token, circle.id]);
  await context.route(/arcgisonline|tile\.openstreetmap|basemaps\.cartocdn|protomaps|\.pmtiles/, (route) => route.fulfill({ status: 204, body: "" }));
  let posts = 0;
  await context.route("**/api/plans", async (route) => {
    if (route.request().method() === "POST") {
      posts += 1;
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    await route.continue();
  });
  const page = await context.newPage();
  try {
    await page.clock.setFixedTime(NOW);
    await page.goto(hangry.baseUrl);
    await page.getByRole("heading", { name: "Now", exact: true, level: 1 }).waitFor();
    await dismissPaymentReminder(page);
    await openPlanSheet(page);
    await typePlan(page, "Ramen night");
    await ensureDay(page);
    const add = page.locator("form.sheet").getByRole("button", { name: "Add plan", exact: true });
    await add.click();
    await add.click({ noWaitAfter: true, force: true }).catch(() => {});
    await page.locator("form.sheet #plan-card-title").press("Enter").catch(() => {});
    await page.locator(".card-plan", { hasText: "Ramen night" }).waitFor({ timeout: 15_000 });
    await page.waitForTimeout(2500);
    fs.mkdirSync(SHOT_DIR, { recursive: true });
    await page.screenshot({ path: path.join(SHOT_DIR, "after-double-tap.png") });
    assert.equal(posts, 1, "one POST sent");
    assert.equal((await call("GET", "/api/plans", host.token)).plans.length, 1, "one plan stored");
  } finally {
    await context.close();
  }
});
