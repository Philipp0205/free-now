import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import type { Page } from "playwright-core";
import { skipWhatsNew } from "./whats-new-seen.js";
import { closeRow, openPlanDetails, submitPlan } from "./plan-sheet.js";
import { SIZES, UA, dismissPaymentReminder, useHangry } from "./harness.js";
import { testEmail } from "../http.js";

// Fake people only. Screenshots go to test/ui/screenshots (gitignored).
const SHOT_DIR = path.resolve("test/ui/screenshots/availability-poll");
const COMPACT_DIR = path.resolve("test/ui/screenshots/compact-poll");
// Tue 10 Nov 2026, 11:00 UTC. Server and browser share this clock.
const NOW = Date.parse("2026-11-10T11:00:00Z");
const hangry = useHangry({ tz: "UTC", now: () => NOW });

const VIEWPORTS = [...SIZES.map(([w, h]) => ({ w, h, desktop: false })), { w: 1280, h: 800, desktop: true }];

async function shot(page: Page, size: string, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(SHOT_DIR, `${size}-${name}.png`), animations: "disabled" });
}

/** Alex and Bea share a circle. Olli is alone in another one. */
async function seed() {
  const alex = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Alex" });
  const circle = (await hangry.call("POST", "/api/circles", alex.token, { name: "Friends" })).circle;
  const bea = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Bea", code: circle.inviteCode });
  const olli = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Olli" });
  const elsewhere = (await hangry.call("POST", "/api/circles", olli.token, { name: "Elsewhere" })).circle;
  hangry.confirmEmails();
  return { alex, bea, olli, circle, elsewhere };
}

async function open(token: string, circleId: string, view: { w: number; h: number; desktop: boolean }, scheme: "light" | "dark"): Promise<Page> {
  const context = await hangry.browser.newContext({
    viewport: { width: view.w, height: view.h }, isMobile: !view.desktop, hasTouch: !view.desktop, userAgent: UA, colorScheme: scheme,
  });
  await skipWhatsNew(context);
  await context.addInitScript(([value, circle]) => {
    localStorage.setItem("fn_install_later", String(Date.now()));
    localStorage.setItem("fn_installed", "1");
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_circle", circle);
  }, [token, circleId]);
  await context.route(/arcgisonline|tile\.openstreetmap|basemaps\.cartocdn|protomaps|\.pmtiles/, (route) => route.fulfill({ status: 204, body: "" }));
  const page = await context.newPage();
  await page.clock.setFixedTime(NOW);
  await page.goto(hangry.baseUrl);
  await page.getByRole("heading", { name: "Now", exact: true, level: 1 }).waitFor();
  await dismissPaymentReminder(page);
  return page;
}

/** The page never scrolls sideways, whatever the width. */
async function assertNoSideScroll(page: Page) {
  const wide = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  assert.equal(wide, false, "no horizontal scroll");
}

/** The poll link lives on the Free now sheet that a live free post opens, so the caller already has one. */
async function ask(page: Page, size: string) {
  await page.getByRole("button", { name: "Let friends know you're free now" }).click();
  const free = page.locator("form.sheet");
  const link = free.getByRole("button", { name: "Ask when people are free", exact: true });
  await link.waitFor();
  assert.ok((await link.boundingBox())!.height >= 44, "a 44px tap target");
  await shot(page, size, "1-free-sheet");
  await link.click();
  const sheet = page.locator("form.sheet[aria-label='When are you free?']");
  await sheet.waitFor();
  await sheet.locator("#ap-title").fill("Game night");
  await sheet.getByLabel("Date for option 1").fill("2026-11-12");
  await sheet.getByLabel("Time for option 1 (optional)").fill("19:00");
  await sheet.getByLabel("Date for option 2").fill("2026-11-13");
  await shot(page, size, "2-ask-sheet");
  await sheet.getByRole("button", { name: "Ask", exact: true }).click();
  await sheet.waitFor({ state: "detached" });
}

for (const view of VIEWPORTS) {
  const size = `${view.w}x${view.h}`;
  test(`ask when people are free, vote, make it a plan (${size})`, { timeout: 180_000 }, async () => {
    const { alex, bea, circle } = await seed();
    await hangry.call("POST", "/api/socials", alex.token, { note: "Coffee" });
    const mine = await open(alex.token, circle.id, view, view.desktop ? "light" : "dark");
    const errors: string[] = [];
    mine.on("pageerror", (error) => errors.push(error.message));
    try {
      await ask(mine, size);
      const card = mine.locator(".ap-card");
      await card.waitFor();
      await expect(card.locator(".ap-title")).toHaveText("Game night");
      await expect(card.locator(".ap-when")).toHaveText(["Thu 12 Nov · 19:00", "Fri 13 Nov"]);
      await expect(card.getByRole("button", { name: "Make it a plan" })).toHaveCount(2);
      await assertNoSideScroll(mine);
      await shot(mine, size, "3-creator-card");

      const theirs = await open(bea.token, circle.id, view, view.desktop ? "dark" : "light");
      try {
        const theirCard = theirs.locator(".ap-card");
        await theirCard.waitFor();
        await expect(theirCard.locator(".ap-kicker")).toHaveText("Alex asks");
        await expect(theirCard.getByRole("button", { name: "Make it a plan" })).toHaveCount(0);
        const picks = theirCard.locator(".ap-pick");
        await picks.nth(0).click();
        // The first vote collapses the card; tapping the summary brings the rows back.
        await theirCard.getByRole("button", { expanded: false }).click();
        await picks.nth(1).click();
        await expect(picks.nth(0)).toHaveAttribute("aria-pressed", "true");
        await expect(picks.nth(1)).toHaveAttribute("aria-pressed", "true");
        await picks.nth(1).click();
        await expect(picks.nth(1)).toHaveAttribute("aria-pressed", "false");
        await expect(picks.nth(0).locator(".ap-count")).toHaveText("1 vote");
        await expect(picks.nth(1).locator(".ap-count")).toHaveText("0 votes");
        await assertNoSideScroll(theirs);
        await shot(theirs, size, "4-voter-card");
      } finally {
        await theirs.context().close();
      }

      const first = mine.locator(".ap-option").nth(0);
      const firstPick = first.locator(".ap-pick");
      await expect(firstPick).toHaveAttribute("aria-label", "Thu 12 Nov · 19:00, 1 vote, Bea", { timeout: 15_000 });
      await expect(firstPick).toHaveAttribute("title", "Bea");
      await expect(firstPick.locator(".ap-voters .avatar")).toHaveCount(1);
      await expect(first.locator(".ap-count")).toHaveText("1 vote");
      const second = mine.locator(".ap-option").nth(1);
      await expect(second.locator(".ap-pick")).toHaveAttribute("aria-label", "Fri 13 Nov, 0 votes");
      await expect(second.locator(".ap-voters")).toHaveCount(0);
      await expect(second.locator(".ap-count")).toHaveText("0 votes");
      for (const pick of await mine.locator(".ap-pick").all()) {
        const box = await pick.boundingBox();
        assert.ok(box && box.height >= 44, "each row is a 44px tap target");
      }
      await assertNoSideScroll(mine);
      await shot(mine, size, "5-creator-sees-votes");
      fs.mkdirSync(COMPACT_DIR, { recursive: true });
      await mine.locator(".ap-card").screenshot({ path: path.join(COMPACT_DIR, `${size}-card.png`), animations: "disabled" });

      // Closing the plan sheet without saving leaves the poll open.
      await first.getByRole("button", { name: "Make it a plan" }).click();
      const sheet = mine.locator("form.sheet");
      await openPlanDetails(mine);
      await expect(sheet.locator("#plan-date")).toHaveValue("2026-11-12");
      await expect(sheet.locator("#plan-time")).toHaveValue("19:00");
      await closeRow(mine, "#plan-card-edit-when");
      await expect(mine.locator("#plan-card-when")).not.toHaveText("Pick a day");
      await expect(mine.locator("#plan-card-when")).toHaveText(/ \u00b7 19:00$/);
      await shot(mine, size, "6-plan-sheet-prefilled");
      await mine.locator(".scrim").dispatchEvent("click"); // the tall plan sheet covers the scrim's corner
      await sheet.waitFor({ state: "detached" });
      await expect(mine.locator(".ap-card")).toHaveCount(1);

      // Saving it closes the poll.
      await first.getByRole("button", { name: "Make it a plan" }).click();
      await sheet.locator("#sheet-note").fill("Game night Alex's");
      await submitPlan(mine);
      await sheet.waitFor({ state: "detached" });
      await expect(mine.locator(".ap-card")).toHaveCount(0);
      await mine.locator("article[data-plan]").first().waitFor();
      const plan = hangry.db.prepare("SELECT for_date, at_time FROM plans WHERE circle_id = ?").get(circle.id) as { for_date: string; at_time: string };
      assert.deepEqual({ ...plan }, { for_date: "2026-11-12", at_time: "19:00" });
      assert.equal(hangry.db.prepare("SELECT COUNT(*) AS n FROM availability_polls WHERE circle_id = ? AND closed_at IS NOT NULL AND plan_id IS NOT NULL").get(circle.id)?.n, 1);
      await shot(mine, size, "7-after-plan");
    } finally {
      await mine.context().close();
    }
    assert.deepEqual(errors, []);
  });
}

test("a user outside the circle sees no poll card", { timeout: 120_000 }, async () => {
  const { alex, olli, circle, elsewhere } = await seed();
  await hangry.call("POST", `/api/circles/${circle.id}/availability-polls`, alex.token, {
    title: "Secret plans", options: [{ date: "2026-11-12" }, { date: "2026-11-13" }],
  });
  const outsider = await open(olli.token, elsewhere.id, { w: 360, h: 640, desktop: false }, "dark");
  try {
    await outsider.waitForTimeout(3500);
    assert.equal(await outsider.locator(".ap-card").count(), 0);
    assert.equal(await outsider.getByText("Secret plans").count(), 0);
    await shot(outsider, "360x640", "8-outsider");
  } finally {
    await outsider.context().close();
  }
});
