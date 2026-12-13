import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import type { Page } from "playwright-core";
import { SIZES, UA, openYou, testEmail, useHangry } from "./harness.js";
import { skipWhatsNew } from "./whats-new-seen.js";

const SHOT_DIR = path.resolve("test/ui/screenshots/circle-mascots");
const hangry = useHangry();
const NAMES = ["Tortilla", "Mild", "Medium", "Spicy", "Hot", "Fuego", "Volcán"];
const FACES = ["neutral", "smile", "grin", "open", "glad", "beam", "stars"];

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, name), animations: "disabled" });
}

/** A fake admin with a new circle, and a fake member who joined it. */
async function seeded() {
  const admin = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Admin Ada" });
  const circle = (await hangry.call("POST", "/api/circles", admin.token, { name: "Bike Club" })).circle;
  const member = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Member Max", code: circle.inviteCode });
  return { admin: admin.token as string, member: member.token as string, circleId: circle.id as string };
}

async function open(token: string, circleId: string, width: number, height: number): Promise<Page> {
  hangry.confirmEmails();
  const context = await hangry.browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, userAgent: UA, colorScheme: "light" });
  await skipWhatsNew(context);
  const page = await context.newPage();
  await page.goto(`${hangry.baseUrl}/robots.txt`);
  await page.evaluate(({ value, circle }) => {
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_circle", circle);
    localStorage.setItem("fn_installed", "1");
    localStorage.setItem("fn_install_later", String(Date.now()));
  }, { value: token, circle: circleId });
  await page.goto(hangry.baseUrl);
  await page.locator(".tabbar").waitFor();
  return page;
}

const openCircle = (page: Page) => page.locator(".tabbar").getByRole("button", { name: "Circle", exact: true }).click();

test("an admin picks a mascot in circle settings and sees it on home, You and in every stage", async () => {
  for (const [width, height] of SIZES) {
    const who = await seeded();
    const page = await open(who.admin, who.circleId, width, height);
    try {
      await expect(page.locator(".orb.taco-shell")).toHaveAttribute("data-mascot", "taco");
      await openCircle(page);
      await page.locator("#mascot-row").click();
      const picker = page.getByRole("dialog", { name: "Pick a mascot", exact: true });
      await expect(picker).toBeVisible();
      await expect(picker.locator(".mascot-group h3")).toHaveText(["Friends", "Sports", "Interests", "Food"]);
      await expect(picker.locator(".mascot-choice")).toHaveCount(20);
      await expect(picker.locator(".mascot-choice.on")).toHaveAttribute("data-mascot", "taco");
      await shot(page, `picker-${width}.png`);
      const pick = width === 320 ? "bicycle" : width === 360 ? "fox" : "wine";
      await picker.locator(`.mascot-choice[data-mascot="${pick}"]`).click();
      await expect(picker).toHaveCount(0);
      await expect(page.locator("#mascot-row")).toHaveAttribute("aria-label", /^Mascot: /);

      await page.locator(".tabbar").getByRole("button", { name: "Now", exact: true }).click();
      const orb = page.locator(".orb.taco-shell");
      await expect(orb).toHaveAttribute("data-mascot", pick);
      await expect(orb.locator("image")).toHaveCount(1);
      await expect(orb.locator(".t-face")).toHaveCount(0);
      await shot(page, `home-${pick}-${width}.png`);

      await openYou(page);
      const card = page.locator(".taco-card");
      await expect(card.locator("svg.taco-still")).toHaveAttribute("data-mascot", pick);
      await card.locator(".taco-level-btn").click();
      const sheet = page.getByRole("dialog", { name: `The circle ${pick} stages`, exact: true });
      await expect(sheet.locator("h2")).toHaveText(`The circle ${pick} stages`);
      const rows = sheet.locator(".taco-level-row");
      await expect(rows).toHaveCount(7);
      for (let level = 0; level <= 6; level += 1) {
        const art = rows.nth(level).locator("svg.taco-still");
        await expect(art).toHaveAttribute("data-mascot", pick);
        await expect(art.locator("image")).toHaveCount(1);
        await expect(art.locator(".t-heat-flame")).toHaveCount([0, 0, 0, 0, 0, 5, 7][level]);
        const calm = pick !== "fox";
        await expect(art.locator(".t-joy")).toHaveCount(level > 0 || calm ? 1 : 0);
        if (level > 0) await expect(art.locator(".t-joy")).toHaveAttribute("data-expression", FACES[level]);
        else if (calm) await expect(art.locator(".t-joy")).toHaveAttribute("data-expression", "sleepy");
        await expect(rows.nth(level).locator(".taco-level-name")).toHaveText(NAMES[level]);
      }
      await shot(page, `stages-${pick}-${width}.png`);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok(overflow <= 0, `${width}px has no sideways scroll`);
    } finally {
      await page.context().close();
    }
  }
});

test("a member sees the current mascot but no picker, and the server says no", async () => {
  const who = await seeded();
  const page = await open(who.member, who.circleId, 360, 740);
  try {
    await openCircle(page);
    const row = page.locator("#mascot-row");
    await expect(row).toBeDisabled();
    await expect(row).toContainText("Taco");
    await expect(page.getByText("Only admins can change the mascot", { exact: true })).toBeVisible();
    await row.click({ force: true });
    await expect(page.getByRole("dialog", { name: "Pick a mascot", exact: true })).toHaveCount(0);
    await shot(page, "member-row.png");
    await assert.rejects(hangry.call("PUT", "/api/circles/mascot", who.member, { mascot: "cat" }), /403/);
  } finally {
    await page.context().close();
  }
});
