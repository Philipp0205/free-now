import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import type { Page } from "playwright-core";
import { UA, testEmail, useHangry } from "./harness.js";
import { skipWhatsNew } from "./whats-new-seen.js";

// Fake people only. Screenshots go to test/ui/screenshots/mascot-stage0-face (gitignored).
const SHOT_DIR = path.resolve("test/ui/screenshots/mascot-stage0-face");
const hangry = useHangry();
const OBJECTS = ["bicycle", "biceps", "running-shoe", "soccer-ball", "wine", "popcorn", "guitar", "books", "coffee", "pizza", "avocado", "burrito"];

/** A fake admin with a fresh stage-0 circle that picked a mascot. */
async function circleWith(mascot: string) {
  const ana = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Ana" });
  const made = (await hangry.call("POST", "/api/circles", ana.token, { name: `${mascot} club` })).circle;
  await hangry.call("PUT", "/api/circles/mascot", ana.token, { mascot });
  return { token: ana.token as string, circleId: made.id as string };
}

async function open(who: { token: string; circleId: string }): Promise<Page> {
  hangry.confirmEmails();
  const context = await hangry.browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, userAgent: UA, deviceScaleFactor: 2 });
  await skipWhatsNew(context);
  const page = await context.newPage();
  await page.goto(`${hangry.baseUrl}/robots.txt`);
  await page.evaluate(([token, id]) => {
    localStorage.setItem("fn_token", token as string);
    localStorage.setItem("fn_circle", id as string);
    localStorage.setItem("fn_install_later", String(Date.now()));
  }, [who.token, who.circleId]);
  await page.goto(hangry.baseUrl);
  await page.locator(".tabbar").waitFor();
  return page;
}

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, name), animations: "disabled" });
}

test("every object mascot shows the calm sleepy face on the home button at stage 0", { timeout: 240_000 }, async () => {
  for (const mascot of OBJECTS) {
    const page = await open(await circleWith(mascot));
    try {
      const orb = page.locator(".orb.taco-shell");
      await expect(orb).toHaveAttribute("data-mascot", mascot);
      await expect(orb).toHaveAttribute("data-heat", "0");
      await expect(orb.locator(".t-joy")).toHaveCount(1);
      await expect(orb.locator(".t-joy")).toHaveAttribute("data-expression", "sleepy");
      await expect(orb.locator(".t-joy")).toHaveCSS("opacity", "1");
      await shot(page, `home-${mascot}.png`);
    } finally {
      await page.context().close();
    }
  }
});

test("an animal at stage 0 gets no calm face", { timeout: 60_000 }, async () => {
  const page = await open(await circleWith("fox"));
  try {
    await expect(page.locator(".orb.taco-shell")).toHaveAttribute("data-mascot", "fox");
    await expect(page.locator(".orb.taco-shell .t-joy")).toHaveCount(0);
  } finally {
    await page.context().close();
  }
});

test("a long press still pets a stage-0 biceps without a doubled face", { timeout: 60_000 }, async () => {
  const page = await open(await circleWith("biceps"));
  try {
    const box = (await page.locator(".orb.taco-shell").boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.locator(".orb.taco-shell.fx-pet").waitFor({ timeout: 3000 });
    await expect(page.locator(".orb.taco-shell .t-joy")).toHaveCount(1);
    await shot(page, "petted-biceps.png");
    await page.mouse.up();
    await page.waitForTimeout(600);
    expect(await page.locator("form.sheet").count()).toBe(0);
  } finally {
    await page.context().close();
  }
});
