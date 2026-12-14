import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Locator, Page } from "playwright-core";
import { openChipField, openPlanSheet, submitPlan } from "./plan-sheet.js";
import { UA as CHROME_UA, testEmail, useHangry } from "./harness.js";

const hangry = useHangry();
const SHOT_DIR = path.resolve("test/ui/screenshots/category-search");
const BUTTON = "#sheet-category";

test("type kino, tap culture, and the card shows the culture chip", { timeout: 120_000 }, async () => {
  for (const [width, height] of [[320, 568], [412, 915]]) {
    const page = await phone(width, height);
    try {
      await signIn(page, "Alex");
      await openPlanSheet(page);
      await page.locator("#sheet-note").fill("Meeting");
      await openChipField(page, "category");
      const button = page.locator(BUTTON);
      assert.equal(await button.textContent(), "Auto");
      assert.equal(await button.getAttribute("aria-haspopup"), "listbox");
      assert.equal(await button.getAttribute("aria-expanded"), "false");
      await button.tap();
      const search = page.locator(`${BUTTON}-search`);
      assert.equal(await button.getAttribute("aria-expanded"), "true");
      assert.ok(await search.evaluate((node) => node === document.activeElement), "the search box has focus");
      assert.equal(await search.getAttribute("role"), "combobox");
      assert.equal(await page.locator(`${BUTTON}-list [role="option"]`).count(), 11);
      await search.fill("kino");
      const list = page.locator(`${BUTTON}-list`);
      assert.equal(await list.locator('[role="option"]').count(), 1);
      await shot(page, `kino-${width}`);
      await list.locator('[data-value="culture"]').tap();
      assert.equal(await button.textContent(), "🎭 culture");
      assert.equal(await button.getAttribute("aria-expanded"), "false");
      await submitAdd(page);
      const chip = cardOf(page, "Meeting").locator(".category-chip");
      await chip.waitFor();
      assert.equal(await chip.getAttribute("aria-label"), "Category: culture");
      await shot(page, `chip-${width}`);
    } finally {
      await page.context().close();
    }
  }
});

test("desktop keyboard: arrows and Enter pick, Esc closes only the list", { timeout: 120_000 }, async () => {
  const context = await hangry.browser.newContext({ viewport: { width: 1280, height: 800 }, userAgent: CHROME_UA });
  const page = await context.newPage();
  try {
    await signIn(page, "Alex");
    await openPlanSheet(page);
    await page.locator("#sheet-note").fill("Plan");
    await openChipField(page, "category");
    const button = page.locator(BUTTON);
    const search = page.locator(`${BUTTON}-search`);
    await button.click();
    await search.fill("o");
    const active = () => search.getAttribute("aria-activedescendant");
    const first = await active();
    await page.keyboard.press("ArrowDown");
    assert.notEqual(await active(), first, "ArrowDown moves the active option");
    await page.keyboard.press("ArrowUp");
    assert.equal(await active(), first, "ArrowUp moves back");
    await search.fill("bier");
    await page.keyboard.press("Enter");
    assert.equal(await button.textContent(), "🍻 drinks");

    await button.click();
    await page.keyboard.press("Escape");
    assert.equal(await button.getAttribute("aria-expanded"), "false");
    assert.equal(await page.locator("form.sheet").count(), 1, "Esc leaves the sheet open");
    await shot(page, "desktop-closed");
  } finally {
    await context.close();
  }
});

test("no match shows an empty state and Auto keeps automatic categories", { timeout: 120_000 }, async () => {
  const page = await phone(412, 915);
  try {
    await signIn(page, "Alex");
    await openPlanSheet(page);
    await page.locator("#sheet-note").fill("Sushi night");
    await openChipField(page, "category");
    const button = page.locator(BUTTON);
    await button.click();
    await page.locator(`${BUTTON}-search`).fill("zzqx");
    const empty = page.locator(`${BUTTON}-list .category-empty`);
    assert.equal(await empty.textContent(), "No category found");
    await shot(page, "empty");
    await page.locator(`${BUTTON}-search`).fill("sport");
    await page.locator(`${BUTTON}-list [data-value="sport"]`).tap();
    await button.click();
    await page.locator(`${BUTTON}-list [data-value="auto"]`).tap();
    assert.equal(await button.textContent(), "Auto");
    await submitAdd(page);
    const chip = cardOf(page, "Sushi night").locator(".category-chip");
    await chip.waitFor();
    assert.equal(await chip.getAttribute("aria-label"), "Category: food");
  } finally {
    await page.context().close();
  }
});

function cardOf(page: Page, title: string): Locator {
  return page.locator(".card-plan", { has: page.getByRole("heading", { name: title, exact: true }) });
}

async function submitAdd(page: Page) {
  const created = page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith("/api/plans"));
  await submitPlan(page);
  assert.equal((await created).status(), 201);
}

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

async function phone(width: number, height: number) {
  const context = await hangry.browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, userAgent: CHROME_UA });
  await context.route("**/api/geocode?**", (route) => route.fulfill({ json: { results: [], place: "", area: "" } }));
  await context.route(/arcgisonline|tile\.openstreetmap|basemaps\.cartocdn/, (route) => route.abort());
  return context.newPage();
}

async function dismiss(page: Page) {
  const later = page.locator(".sheet button.btn.ghost", { hasText: "Not now" });
  if (await later.waitFor({ timeout: 1500 }).then(() => true).catch(() => false)) await later.click();
}

async function signIn(page: Page, name: string) {
  await page.goto(hangry.baseUrl);
  await page.locator("#name").fill(name);
  await page.locator("#email").fill(testEmail());
  await page.getByRole("button", { name: "Continue" }).click();
  await dismiss(page);
  await page.locator("#circle-name").fill("friends");
  await page.getByRole("button", { name: "Create circle" }).click();
  await dismiss(page);
  await page.getByRole("button", { name: "Let friends know you're free now" }).waitFor();
}
