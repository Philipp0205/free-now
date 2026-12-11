import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import type { Page } from "playwright-core";
import { skipWhatsNew } from "./whats-new-seen.js";
import { SIZES, UA, dismissPaymentReminder, useHangry } from "./harness.js";
import { testEmail } from "../http.js";

// Fake people only. Screenshots go to test/ui/screenshots (gitignored).
const SHOT_DIR = path.resolve("test/ui/screenshots/compact-poll");
// Tue 10 Nov 2026, 11:00 UTC.
const NOW = Date.parse("2026-11-10T11:00:00Z");
const hangry = useHangry({ tz: "UTC", now: () => NOW });

async function open(token: string, circleId: string, width: number, height: number, scheme: "light" | "dark"): Promise<Page> {
  const context = await hangry.browser.newContext({
    viewport: { width, height }, isMobile: true, hasTouch: true, userAgent: UA, colorScheme: scheme,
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

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`), animations: "disabled" });
}

SIZES.forEach(([width, height], index) => {
  const scheme = index % 2 ? "dark" : "light";
  test(`a voted poll collapses to one row and expands to change the vote (${width}x${height}, ${scheme})`, { timeout: 180_000 }, async () => {
    const alex = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Alex" });
    const circle = (await hangry.call("POST", "/api/circles", alex.token, { name: "Friends" })).circle;
    const bea = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Bea", code: circle.inviteCode });
    hangry.confirmEmails();
    const options = [{ date: "2026-11-12", time: "19:00" }, { date: "2026-11-13" }];
    await hangry.call("POST", `/api/circles/${circle.id}/availability-polls`, alex.token, { title: "Game night", options });
    await hangry.call("POST", `/api/circles/${circle.id}/availability-polls`, alex.token, { title: "Hike day", options });
    const page = await open(bea.token, circle.id, width, height, scheme);
    try {
      const game = page.locator("article.ap-card", { hasText: "Game night" });
      const hike = page.locator("article.ap-card", { hasText: "Hike day" });
      await game.waitFor();
      await expect(game.locator(".ap-pick")).toHaveCount(2);
      await expect(hike.locator(".ap-pick")).toHaveCount(2);

      await game.locator(".ap-pick").nth(0).click();
      const summary = game.getByRole("button", { expanded: false });
      await expect(summary).toBeVisible();
      await expect(game.locator(".ap-pick")).toHaveCount(0);
      await expect(summary).toContainText("Game night");
      await expect(summary).toContainText("Thu 12 Nov · 19:00");
      await expect(summary).toContainText("1 vote");
      const box = await summary.boundingBox();
      assert.ok(box && box.height >= 44, "the summary is a 44px tap target");
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth), false, "no horizontal scroll");
      await expect(hike.locator(".ap-pick")).toHaveCount(2); // a poll with no vote stays open
      await shot(page, `${width}x${height}-collapsed`);

      await summary.click();
      await expect(game.locator(".ap-pick")).toHaveCount(2);
      await expect(game.locator(".ap-pick").nth(0)).toHaveAttribute("aria-pressed", "true");
      await shot(page, `${width}x${height}-expanded`);

      // Change the vote: move it to the second day.
      await game.locator(".ap-pick").nth(1).click();
      await expect(game.locator(".ap-pick").nth(1)).toHaveAttribute("aria-pressed", "true");
      await game.locator(".ap-pick").nth(0).click();
      await expect(game.locator(".ap-pick").nth(0)).toHaveAttribute("aria-pressed", "false");
      await expect(game.locator(".ap-pick").nth(1)).toHaveAttribute("aria-pressed", "true");
    } finally {
      await page.context().close();
    }
  });
});

test("the creator's voted poll collapses and expands to the Make it a plan buttons", { timeout: 120_000 }, async () => {
  const alex = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Alex" });
  const circle = (await hangry.call("POST", "/api/circles", alex.token, { name: "Friends" })).circle;
  hangry.confirmEmails();
  await hangry.call("POST", `/api/circles/${circle.id}/availability-polls`, alex.token, {
    title: "Pizza", options: [{ date: "2026-11-12" }, { date: "2026-11-13" }],
  });
  const page = await open(alex.token, circle.id, 320, 568, "dark");
  try {
    const card = page.locator("article.ap-card", { hasText: "Pizza" });
    await card.locator(".ap-pick").nth(1).click();
    const summary = card.getByRole("button", { expanded: false });
    await expect(summary).toContainText("Fri 13 Nov");
    await expect(card.getByRole("button", { name: "Make it a plan" })).toHaveCount(0);
    await summary.click();
    await expect(card.getByRole("button", { name: "Make it a plan" })).toHaveCount(2);
  } finally {
    await page.context().close();
  }
});
