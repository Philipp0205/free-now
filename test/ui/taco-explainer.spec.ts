import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import type { Page } from "playwright-core";
import { SIZES, UA, openYou, testEmail, useHangry } from "./harness.js";
import { skipWhatsNew } from "./whats-new-seen.js";

const SHOT_DIR = path.resolve("test/ui/screenshots/taco-explainer");
const hangry = useHangry();
const DAY = 24 * 60 * 60 * 1000;
const NAMES = ["Tortilla", "Mild", "Medium", "Spicy", "Hot", "Fuego", "Volcán"];
const GEAR_BY_LEVEL = [[], ["lime"], ["bandana"], ["maracas"], ["sauce"], ["poncho"], ["chain", "glints", "podium"]];

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, name), animations: "disabled" });
}

/** A fake person with 10 recent points, 2 of them about to leave the 60 day window. */
async function seeded() {
  const made = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Sheet Sam" });
  const circle = (await hangry.call("POST", "/api/circles", made.token, { name: "Friends" })).circle;
  const id = (await hangry.call("GET", "/api/me", made.token)).user.id as string;
  const insert = hangry.db.prepare("INSERT INTO taco_points (user_id, kind, event_id, role, earned_at) VALUES (?, 'plan', ?, 'join', ?)");
  for (let i = 0; i < 10; i += 1) insert.run(id, `seed-${i}`, Date.now() - (i < 2 ? 55 : 5) * DAY);
  return { token: made.token as string, circleId: circle.id as string };
}

async function open(who: { token: string; circleId: string }, width: number, height: number, scheme: "dark" | "light"): Promise<Page> {
  hangry.confirmEmails();
  const context = await hangry.browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, userAgent: UA, colorScheme: scheme });
  await skipWhatsNew(context);
  const page = await context.newPage();
  await page.goto(`${hangry.baseUrl}/robots.txt`);
  await page.evaluate(({ value, circle }) => {
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_circle", circle);
    localStorage.setItem("fn_installed", "1");
    localStorage.setItem("fn_install_later", String(Date.now()));
  }, { value: who.token, circle: who.circleId });
  await page.goto(hangry.baseUrl);
  await page.locator(".tabbar").waitFor();
  return page;
}

for (const scheme of ["dark", "light"] as const) {
  test(`each level row shows the still taco with that level's gear and its heat name (${scheme})`, async () => {
    const who = await seeded();
    const page = await open(who, 360, 740, scheme);
    try {
      await openYou(page);
      await page.locator(".taco-card").getByRole("button", { name: "How taco levels work", exact: true }).click();
      const sheet = page.getByRole("dialog", { name: "How taco levels work", exact: true });
      await expect(sheet).toBeVisible();
      for (let level = 0; level <= 6; level += 1) {
        const row = sheet.locator(".taco-level-row").nth(level);
        const art = row.locator("svg.taco-still");
        await expect(art).toHaveCount(1);
        await expect(row.locator(".taco-level-name")).toHaveText(NAMES[level]);
        await expect(art).toHaveAttribute("role", "img");
        await expect(art).toHaveAttribute("aria-label", `Taco level ${level}: ${NAMES[level]}`);
        const shown = GEAR_BY_LEVEL.slice(0, level + 1).flat();
        await expect(art.locator(".t-gear")).toHaveCount(shown.length);
        for (const id of shown) await expect(art.locator(`.t-gear-${id}`)).toHaveCount(1);
        await expect(art.locator(".t-face, .t-body, .t-outfit")).toHaveCount(0);
        await expect(art.locator('[class*="mood-"], .t-eyes-closed, .t-sparkle, .t-z')).toHaveCount(0);
        assert.equal(await art.locator("ellipse").count() >= 2, true, "dot eyes");
        const box = (await art.boundingBox())!;
        assert.equal(Math.round(box.width), 56);
        assert.equal(Math.round(box.height), 56);
      }
      await expect(sheet.locator(".taco-level-row svg.taco-art:not(.taco-still)")).toHaveCount(0);
      fs.mkdirSync(path.resolve("test/ui/screenshots/mascot-flair"), { recursive: true });
      await page.screenshot({ path: path.resolve(`test/ui/screenshots/mascot-flair/sheet-${scheme}.png`), animations: "disabled" });
    } finally {
      await page.context().close();
    }
  });
}

for (const scheme of ["dark", "light"] as const) {
  test(`tapping the level opens the explainer with every level and the rules, and back closes it (${scheme})`, async () => {
    const who = await seeded();
    for (const [width, height] of SIZES) {
      const page = await open(who, width, height, scheme);
      await openYou(page);
      await page.locator(".taco-card").getByRole("button", { name: "How taco levels work", exact: true }).click();
      const sheet = page.getByRole("dialog", { name: "How taco levels work", exact: true });
      await expect(sheet).toBeVisible();
      for (const name of NAMES) await expect(sheet.locator(".taco-level-name", { hasText: name })).toHaveCount(1);
      await expect(sheet.locator(".taco-level-row")).toHaveCount(7);
      await expect(sheet.locator(".taco-level-row.current .taco-level-name")).toHaveText("Medium");
      await expect(sheet.locator(".taco-mine")).toHaveText("10 points. 5 more points to Spicy");
      await expect(sheet.getByText("Join an event that happened: 1", { exact: true })).toBeVisible();
      await expect(sheet.getByText("Host an event: 3, plus 1 for each friend who joins, up to 5", { exact: true })).toBeVisible();
      await expect(sheet.getByText(/Only the last 60 days count, so a quiet stretch lowers your taco/)).toBeVisible();
      await expect(sheet.getByText("2 points expire in the next 7 days", { exact: true })).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok(overflow <= 0, `${width}px has no sideways scroll`);
      await shot(page, `explainer-${scheme}-${width}.png`);
      await page.evaluate(() => history.back());
      await expect(sheet).toHaveCount(0);
      await page.context().close();
    }
  });
}
