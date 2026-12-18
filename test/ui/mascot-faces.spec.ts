import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import type { Page } from "playwright-core";
import { SIZES, UA, openYou, testEmail, useHangry } from "./harness.js";
import { seedMeetups } from "./heat-seed.js";
import { skipWhatsNew } from "./whats-new-seen.js";

// Fake people only. Screenshots go to test/ui/screenshots/mascot-faces (gitignored).
const SHOT_DIR = path.resolve("test/ui/screenshots/mascot-faces");
const DAYTIME = "2026-12-10T14:00:00Z";
const hangry = useHangry({ tz: "UTC" });
const FACES = ["neutral", "smile", "grin", "open", "glad", "beam", "stars"];

/** A fake circle at heat level 6 (14 meetups) whose admin picked the cat. */
async function catCircle() {
  const ana = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Ana" });
  const made = (await hangry.call("POST", "/api/circles", ana.token, { name: "Cat friends" })).circle;
  const code = (await hangry.call("GET", "/api/me", ana.token)).circle.inviteCode as string;
  const ids: string[] = [];
  for (const name of ["Bea", "Cy", "Dan"]) ids.push((await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name, code })).user.id);
  seedMeetups(hangry.db, made.id, ids[0], ids.slice(1), 14);
  await hangry.call("PUT", "/api/circles/mascot", ana.token, { mascot: "cat" });
  return { token: ana.token as string, circleId: made.id as string };
}

async function open(who: { token: string; circleId: string }, width: number, height: number): Promise<Page> {
  hangry.confirmEmails();
  const context = await hangry.browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, userAgent: UA, timezoneId: "UTC", deviceScaleFactor: 2 });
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
  await page.locator(".tabbar").waitFor();
  return page;
}

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, name), animations: "disabled" });
}

test("a non-taco mascot shows the stage face on Now, in every stage row from stage 1 up, and in the picker", { timeout: 120_000 }, async () => {
  const who = await catCircle();
  for (const [width, height] of SIZES) {
    const page = await open(who, width, height);
    try {
      const orb = page.locator(".orb.taco-shell");
      await expect(orb).toHaveAttribute("data-mascot", "cat");
      await expect(orb.locator(".t-face")).toHaveCount(0);
      await expect(orb.locator(".t-joy")).toHaveAttribute("data-expression", "stars");
      await expect(orb.locator(".t-joy")).toHaveCSS("opacity", "1");
      await shot(page, `now-cat-${width}.png`);

      await openYou(page);
      await page.locator(".taco-card .taco-level-btn").click();
      const sheet = page.getByRole("dialog", { name: "The circle cat stages", exact: true });
      const rows = sheet.locator(".taco-level-row");
      await expect(rows).toHaveCount(7);
      await expect(rows.nth(0).locator(".t-joy")).toHaveCount(0);
      for (let level = 1; level <= 6; level += 1) {
        await expect(rows.nth(level).locator(".t-joy")).toHaveAttribute("data-expression", FACES[level]);
      }
      await shot(page, `stages-cat-${width}.png`);
    } finally {
      await page.context().close();
    }
  }
});

test("the mascot picker shows each mascot's stage face at the circle's stage", async () => {
  const who = await catCircle();
  const page = await open(who, 360, 740);
  try {
    await page.locator(".tabbar").getByRole("button", { name: "Circle", exact: true }).click();
    await page.locator("#mascot-row").click();
    const picker = page.getByRole("dialog", { name: "Pick a mascot", exact: true });
    await expect(picker.locator(".mascot-choice")).toHaveCount(20);
    await expect(picker.locator(".mascot-choice .t-joy[data-expression='stars']")).toHaveCount(20);
    await shot(page, "picker-360.png");
  } finally {
    await page.context().close();
  }
});
