import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { skipWhatsNew } from "./whats-new-seen.js";
import { useHangry } from "./harness.js";
import { testEmail } from "../http.js";

// Fake people only. Screenshots go to test/ui/screenshots/app-kit-090 (gitignored).
const SHOT_DIR = path.resolve("test/ui/screenshots/app-kit-090");
const hangry = useHangry();
const { call } = hangry;

async function seed(name: string, notes: string[]) {
  const finn = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Finn" });
  const circle = (await call("POST", "/api/circles", finn.token, { name })).circle;
  const uma = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Uma", code: circle.inviteCode });
  for (const note of notes) await call("POST", `/api/plans?circle=${circle.id}`, finn.token, { note });
  return { uma: uma as { token: string }, circle: circle as { id: string } };
}

async function alertsPage(token: string, circleId: string): Promise<Page> {
  const context = await hangry.browser.newContext({ viewport: { width: 1280, height: 800 } });
  await skipWhatsNew(context);
  await context.addInitScript(([value, circle]) => {
    localStorage.setItem("fn_install_later", String(Date.now()));
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_circle", circle);
  }, [token, circleId]);
  const page = await context.newPage();
  await page.goto(hangry.baseUrl);
  const bell = page.locator(".screen-head .icon-btn[aria-label^='Alerts']");
  await bell.locator(".badge").waitFor({ timeout: 10_000 });
  await bell.click();
  await page.locator(".alert-card").nth(2).waitFor();
  return page;
}

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

const rowOf = (page: Page, text: string) => page.locator(".alert-row", { hasText: text });
const focusedRowText = (page: Page) => page.evaluate(() => (document.activeElement?.closest(".alert-row") as HTMLElement | null)?.innerText ?? "");

test("a keyboard dismiss moves focus to the next row's X, else the previous one's, else the Alerts bell", { timeout: 120_000 }, async () => {
  const { uma, circle } = await seed("Kit focus", ["Alpha plan", "Bravo plan", "Charlie plan"]);
  const page = await alertsPage(uma.token, circle.id);
  try {
    // Rows run newest first: Charlie, Bravo, Alpha. Dismiss the first by keyboard.
    const first = page.locator(".alert-row").first();
    await first.locator(".alert-dismiss").focus();
    await page.keyboard.press("Enter");
    await rowOf(page, "Charlie plan").waitFor({ state: "detached" });
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "Dismiss alert");
    assert.ok((await focusedRowText(page)).includes("Bravo"), "focus is on the next row's X");
    await shot(page, "1-focus-next");

    // The last row has no next one: focus goes to the previous row.
    const last = page.locator(".alert-row").last();
    await last.locator(".alert-dismiss").focus();
    await page.keyboard.press("Space");
    await page.locator(".alert-row").nth(1).waitFor({ state: "detached" });
    assert.ok((await focusedRowText(page)).includes("Bravo"), "focus is on the previous row's X");

    // The last alert: Mark all as read leaves with it, so focus lands on the Alerts bell and stays there after the repaint.
    await page.locator(".alert-dismiss").first().focus();
    await page.keyboard.press("Enter");
    await page.locator(".alert-row").first().waitFor({ state: "detached" });
    await page.waitForTimeout(300);
    assert.equal(await page.locator(".mark-all-read").count(), 0, "no Mark all as read with no alerts");
    assert.equal(await page.evaluate(() => document.activeElement?.id), "alerts-bell", "focus is on the Alerts bell");
    assert.match((await page.evaluate(() => document.activeElement?.getAttribute("aria-label"))) ?? "", /^Alerts/);
  } finally {
    await page.context().close();
  }
});

test("a dismiss the server refuses puts the row back and shows the app's error", { timeout: 120_000 }, async () => {
  const { uma, circle } = await seed("Kit error", ["Alpha plan", "Bravo plan", "Charlie plan"]);
  const page = await alertsPage(uma.token, circle.id);
  try {
    await page.route("**/api/notifications/*/read", (route) => route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "Could not dismiss" }) }));
    await rowOf(page, "Bravo plan").locator(".alert-dismiss").click();
    await page.locator(".toast").waitFor({ timeout: 5000 });
    await shot(page, "2-dismiss-failed");
    assert.equal(await page.locator(".alert-card").count(), 3, "all three rows are still there");
    const style = await rowOf(page, "Bravo plan").evaluate((row) => ({ leaving: row.classList.contains("ak-swipe-leaving"), shift: getComputedStyle(row.querySelector(".alert-card")!).transform }));
    assert.equal(style.leaving, false, "the row slid back");
    assert.ok(style.shift === "none" || style.shift === "matrix(1, 0, 0, 1, 0, 0)", style.shift);
  } finally {
    await page.context().close();
  }
});
