import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Locator, Page } from "playwright-core";
import { openChipField, openPlanSheet, submitPlan } from "./plan-sheet.js";
import { UA as CHROME_UA, testEmail, useHangry } from "./harness.js";

const hangry = useHangry();
const SHOT_DIR = path.resolve("test/ui/screenshots/event-categories");
const CONCERT_DIR = path.resolve("test/ui/screenshots/concert-category");

const CASES: Array<[string, string | null]> = [
  ["Sushi night", "food"],
  ["Beer garden", "drinks"],
  ["Padel doubles", "sport"],
  ["Hike", "outdoors"],
  ["Board game evening", "games"],
  ["Kino", "culture"],
  ["Meeting", null],
];

test("plans get an automatic category chip on the card and in the sheet", { timeout: 180_000 }, async () => {
  for (const [width, height] of [[320, 568], [412, 915]]) {
    const page = await phone(width, height);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    try {
      await signIn(page, "Alex");
      for (const [title] of CASES) await addPlan(page, title);
      for (const [title, category] of CASES) await checkChip(page, title, category);
      await cardOf(page, "Padel doubles").scrollIntoViewIfNeeded();
      await shot(page, `cards-${width}`);
      assert.deepEqual(errors, []);
    } finally {
      await page.context().close();
    }
  }
});

test("a manual category sticks after a title edit and Auto resets it", { timeout: 120_000 }, async () => {
  const page = await phone(412, 915);
  try {
    await signIn(page, "Alex");
    await openPlanSheet(page);
    await page.locator("#sheet-note").fill("Meeting");
    await openChipField(page, "category");
    await choose(page, "#sheet-category", "games");
    await submitAdd(page);
    const card = cardOf(page, "Meeting");
    await card.waitFor();
    assert.equal(await card.locator(".category-chip").getAttribute("aria-label"), "Category: games");

    await editPlan(page, card, async () => {
      await page.locator("#admin-note").fill("Sushi night");
      assert.equal(await page.locator("#admin-category").textContent(), "🎲 games", "the form preselects the manual pick");
      await shot(page, "edit-form-manual");
    });
    const renamed = cardOf(page, "Sushi night");
    await renamed.waitFor();
    assert.equal(await renamed.locator(".category-chip").getAttribute("aria-label"), "Category: games", "manual pick survives the rename");

    await editPlan(page, renamed, async () => {
      assert.equal(await page.locator("#admin-category").textContent(), "🎲 games");
      await choose(page, "#admin-category", "auto");
    });
    await page.waitForFunction(() => document.querySelector(".card-plan .category-chip")?.getAttribute("aria-label") === "Category: food");
    assert.equal(await page.locator(".card-plan .category-chip").textContent(), "🍽️ food");
    await shot(page, "after-auto");
  } finally {
    await page.context().close();
  }
});

test("concert is pickable and a movie night with drinks gets the culture chip", { timeout: 120_000 }, async () => {
  const page = await phone(412, 915);
  try {
    await signIn(page, "Alex");
    await openPlanSheet(page);
    await page.locator("#sheet-note").fill("Meeting");
    await openChipField(page, "category");
    await choose(page, "#sheet-category", "concert");
    await shot(page, "form-concert", CONCERT_DIR);
    await submitAdd(page);
    await addPlan(page, "Jazz concert Bix");
    await addPlan(page, "Movie night with drinks");
    await checkChip(page, "Meeting", "concert");
    assert.equal(await cardOf(page, "Meeting").locator(".category-chip").textContent(), "🎤 concert");
    await checkChip(page, "Jazz concert Bix", "concert");
    await checkChip(page, "Movie night with drinks", "culture");
    await shot(page, "cards", CONCERT_DIR);
  } finally {
    await page.context().close();
  }
});

/** Opens the category picker behind `selector` and taps the option with this value. */
async function choose(page: Page, selector: string, value: string) {
  await page.locator(selector).click();
  await page.locator(`${selector}-list [data-value="${value}"]`).click();
}

/** Opens Edit from the card menu, runs the changes, saves and waits for the sheet to close. */
async function editPlan(page: Page, card: Locator, change: () => Promise<void>) {
  await card.getByRole("button", { name: /^More for / }).click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await page.locator("#admin-category").waitFor();
  await change();
  const saved = page.waitForResponse((r) => r.request().method() === "PATCH" && r.url().includes("/api/plans/"));
  await page.locator(".sheet-dock").getByRole("button", { name: "Save" }).click();
  assert.equal((await saved).status(), 200);
  await page.locator("#admin-category").waitFor({ state: "detached" });
}

function cardOf(page: Page, title: string): Locator {
  return page.locator(".card-plan", { has: page.getByRole("heading", { name: title, exact: true }) });
}

async function checkChip(page: Page, title: string, category: string | null) {
  const card = cardOf(page, title);
  await card.waitFor();
  const chip = card.locator(".category-chip");
  if (!category) {
    assert.equal(await chip.count(), 0, `${title} has no chip`);
  } else {
    assert.equal(await chip.getAttribute("aria-label"), `Category: ${category}`, title);
    assert.match((await chip.textContent()) ?? "", new RegExp(category));
  }
  await card.getByRole("heading", { name: title, exact: true }).click();
  const detail = page.locator(".sheet .detail-category");
  if (!category) {
    await page.locator(".sheet h2", { hasText: title }).waitFor();
    assert.equal(await detail.count(), 0, `${title} has no chip in the sheet`);
  } else {
    await detail.waitFor();
    assert.equal(await detail.getAttribute("aria-label"), `Category: ${category}`);
  }
  await page.locator(".sheet").getByRole("button", { name: "Close", exact: true }).click();
  await page.locator(".sheet").waitFor({ state: "detached" });
}

async function submitAdd(page: Page) {
  const created = page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith("/api/plans"));
  await submitPlan(page);
  assert.equal((await created).status(), 201);
}

/** Creates a plan through the real form, with just a title so the server picks the category. */
async function addPlan(page: Page, title: string) {
  await openPlanSheet(page);
  await page.locator("#sheet-note").fill(title);
  await submitAdd(page);
  await cardOf(page, title).waitFor();
}

async function shot(page: Page, name: string, dir = SHOT_DIR) {
  fs.mkdirSync(dir, { recursive: true });
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(dir, `${name}.png`) });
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
