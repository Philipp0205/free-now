import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import type { Page } from "playwright-core";
import { SIZES, UA, testEmail, useHangry } from "./harness.js";
import { seedMeetups } from "./heat-seed.js";
import { skipWhatsNew } from "./whats-new-seen.js";

// Fake people only. Screenshots go to test/ui/screenshots/taco-joy-levels (gitignored).
const SHOT_DIR = path.resolve("test/ui/screenshots/taco-joy-levels");
const NAME = "Let friends know you're free now";
const DAYTIME = "2026-12-10T14:00:00Z";
const hangry = useHangry({ tz: "UTC" });
// Meetups that put a circle at heat level 0..6 (a meetup is worth about 10 heat points).
const MEETUPS = [0, 1, 2, 4, 6, 9, 14];
const FACES = ["neutral", "smile", "grin", "open", "glad", "beam", "stars"];
const SAT = [0.45, 0.7, 0.95, 1.15, 1.3, 1.45, 1.6];
const GLOW = [6, 10, 15, 20, 26, 32, 40];
const EFFECTS = [0, 2, 3, 5, 8, 16, 22];

type Who = { token: string; circleId: string };

/** A fake circle with `meetups` happened meetups hosted by Bea with Cy and Dan in. */
async function circle(meetups: number): Promise<Who> {
  const ana = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Ana" });
  const made = (await hangry.call("POST", "/api/circles", ana.token, { name: "Joy friends" })).circle;
  const code = (await hangry.call("GET", "/api/me", ana.token)).circle.inviteCode as string;
  const ids: string[] = [];
  for (const name of ["Bea", "Cy", "Dan"]) ids.push((await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name, code })).user.id);
  seedMeetups(hangry.db, made.id, ids[0], ids.slice(1), meetups);
  return { token: ana.token, circleId: made.id };
}

async function open(who: Who, size: readonly [number, number], reduced = false): Promise<Page> {
  hangry.confirmEmails();
  const context = await hangry.browser.newContext({
    viewport: { width: size[0], height: size[1] }, isMobile: size[0] < 900, hasTouch: size[0] < 900, userAgent: UA, timezoneId: "UTC",
    deviceScaleFactor: 2, reducedMotion: reduced ? "reduce" : "no-preference",
  });
  await skipWhatsNew(context);
  const page = await context.newPage();
  await page.clock.install({ time: new Date(DAYTIME) });
  await page.goto(`${hangry.baseUrl}/robots.txt`);
  await page.evaluate(([token, id]) => {
    localStorage.setItem("fn_token", token as string);
    localStorage.setItem("fn_circle", id as string);
    localStorage.setItem("fn_install_later", String(Date.now()));
    localStorage.setItem("fn_taco_bubble", JSON.stringify({ day: "1999-01-01", count: 3 }));
  }, [who.token, who.circleId]);
  await page.goto(hangry.baseUrl);
  await page.getByRole("button", { name: NAME }).waitFor();
  return page;
}

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.locator(".now-row").screenshot({ path: path.join(SHOT_DIR, name), animations: "disabled" });
}

const orb = (page: Page) => page.locator(".orb.taco-shell");
const joyVar = (page: Page, name: string) => orb(page).evaluate((n, v) => n.style.getPropertyValue(v), name);

test("each level shows its own face, colour, glow and effects, and each one is more joyful than the last", { timeout: 240_000 }, async () => {
  const glows: number[] = [];
  const periods: number[] = [];
  for (let level = 0; level <= 6; level++) {
    const page = await open(await circle(MEETUPS[level]), SIZES[1]);
    try {
      await expect(orb(page)).toHaveAttribute("data-heat", String(level));
      await expect(orb(page).locator(".t-joy")).toHaveCount(level > 0 ? 1 : 0);
      if (level > 0) {
        await expect(orb(page).locator(".t-joy")).toHaveAttribute("data-expression", FACES[level]);
        await expect(orb(page).locator(".t-joy")).toHaveCSS("opacity", "1");
        await expect(orb(page).locator(".t-eyes-dots")).toHaveCSS("opacity", "0");
      }
      await expect(orb(page).locator(".t-gear")).toHaveCount(0);
      await expect(orb(page).locator(".t-joy-fx path, .t-heat-flame")).toHaveCount(EFFECTS[level]);
      await expect(orb(page).locator(".t-heat-flame")).toHaveCount(level === 5 ? 5 : level === 6 ? 7 : 0);
      await expect(orb(page).locator(".t-joy-heart")).toHaveCount([0, 0, 0, 2, 3, 3, 4][level]);
      assert.equal(await joyVar(page, "--joy-sat"), String(SAT[level]));
      glows.push(Number(await joyVar(page, "--joy-glow")));
      assert.equal(glows[level], GLOW[level]);
      const filter = await orb(page).locator(".t-art").evaluate((n) => getComputedStyle(n).filter);
      assert.ok(filter.includes(`saturate(${SAT[level]})`) && filter.includes("drop-shadow"), `level ${level} filter ${filter}`);
      if (level > 0) {
        // Level 0 naps (mood-sleepy), so the bounce starts at level 1.
        await page.waitForFunction(() => document.querySelector(".orb.taco-shell .t-bounce")?.getAnimations().some((a) => (a as CSSAnimation).animationName === "taco-joy"));
        periods.push(await orb(page).locator(".t-bounce").evaluate((n) => parseFloat(getComputedStyle(n).animationDuration)));
      }
      await shot(page, `level-${level}-${SIZES[1][0]}.png`);
    } finally {
      await page.context().close();
    }
  }
  for (let level = 1; level <= 6; level++) {
    assert.ok(glows[level] > glows[level - 1], `glow grows at ${level}`);
    if (level > 1) assert.ok(periods[level - 1] < periods[level - 2], `bounce speeds up at ${level}`);
  }
});

test("the top stage fits at every phone size and shows the hungry drool on its happy face", { timeout: 120_000 }, async () => {
  const who = await circle(MEETUPS[6]);
  for (const size of SIZES) {
    const page = await open(who, size);
    try {
      await expect(orb(page)).toHaveClass(/mood-hungry/);
      await expect(orb(page).locator(".t-joy")).toHaveAttribute("data-expression", "stars");
      await expect(orb(page).locator(".t-m-hungry")).toHaveCSS("opacity", "1");
      await expect(orb(page).locator(".t-m-hungry ellipse")).toBeHidden();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${size[0]}: no sideways scroll`);
      await shot(page, `level-6-${size[0]}.png`);
    } finally {
      await page.context().close();
    }
  }
});

test("reduced motion stops every animation but the stage face, colour, glow and effects stay", { timeout: 120_000 }, async () => {
  for (const level of [1, 3, 6]) {
    const page = await open(await circle(MEETUPS[level]), SIZES[1], true);
    try {
      await expect(orb(page)).toHaveAttribute("data-heat", String(level));
      const running = await orb(page).locator(".t-art, .t-art *").evaluateAll((nodes) => nodes.filter((n) => n.getAnimations().length > 0 || getComputedStyle(n).animationName !== "none").length);
      assert.equal(running, 0, `level ${level}: nothing animates`);
      await expect(orb(page).locator(".t-joy")).toHaveAttribute("data-expression", FACES[level]);
      await expect(orb(page).locator(".t-joy")).toHaveCSS("opacity", "1");
      await expect(orb(page).locator(".t-joy-fx path, .t-heat-flame")).toHaveCount(EFFECTS[level]);
      await expect(orb(page).locator(".t-joy-fx path").first()).toHaveCSS("opacity", "1");
      const filter = await orb(page).locator(".t-art").evaluate((n) => getComputedStyle(n).filter);
      assert.ok(filter.includes(`saturate(${SAT[level]})`) && filter.includes("drop-shadow"), `level ${level} filter ${filter}`);
      await shot(page, `level-${level}-reduced-motion.png`);
    } finally {
      await page.context().close();
    }
  }
});
