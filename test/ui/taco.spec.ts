import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import type { Page } from "playwright-core";
import { SIZES, UA, openYou, openYouSection, testEmail, useHangry } from "./harness.js";
import { skipWhatsNew } from "./whats-new-seen.js";

const SHOT_DIR = path.resolve("test/ui/screenshots/taco-levels");
const hangry = useHangry();

type Person = { token: string; id: string };

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, name), animations: "disabled" });
}

/** A fake person in the shared circle, with `points` taco points written straight into the durable table. */
async function person(name: string, points: number, code?: string): Promise<Person & { circleId: string; inviteCode: string }> {
  const made = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name, code });
  const circle = code ? (await hangry.call("GET", "/api/me", made.token)).circle : (await hangry.call("POST", "/api/circles", made.token, { name: "Friends" })).circle;
  const id = (await hangry.call("GET", "/api/me", made.token)).user.id as string;
  const insert = hangry.db.prepare("INSERT INTO taco_points (user_id, kind, event_id, role, earned_at) VALUES (?, 'plan', ?, 'join', ?)");
  for (let i = 0; i < points; i += 1) insert.run(id, `seed-${id}-${i}`, Date.now());
  return { token: made.token, id, circleId: circle.id, inviteCode: circle.inviteCode };
}

async function open(who: { token: string; circleId: string }, width = 360, height = 640): Promise<Page> {
  hangry.confirmEmails();
  const context = await hangry.browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, userAgent: UA });
  await skipWhatsNew(context);
  await context.route(/arcgisonline|tile\.openstreetmap|basemaps\.cartocdn|protomaps|\.pmtiles/, (route) => route.fulfill({ status: 204, body: "" }));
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

const LEVELS = [
  { points: 0, level: 0, name: "Empty shell", percent: 0, line: "3 more points to Meat" },
  { points: 4, level: 1, name: "Meat", percent: 20, line: "4 more points to Lettuce" },
  { points: 10, level: 2, name: "Lettuce", percent: 29, line: "5 more points to Cheese" },
  { points: 17, level: 3, name: "Cheese", percent: 13, line: "13 more points to Tomato" },
  { points: 40, level: 4, name: "Tomato", percent: 33, line: "20 more points to Salsa" },
  { points: 90, level: 5, name: "Salsa", percent: 50, line: "30 more points to Fully loaded" },
  { points: 120, level: 6, name: "Fully loaded", percent: 100, line: "Your taco is fully loaded. Nice." },
];

test("each level shows its taco, name, points and progress on You, and the card is in Profile too", async () => {
  const first = await person("Alex", 0);
  for (const spec of LEVELS) {
    const who = spec.points === 0 ? first : await person(`Taco ${spec.level}`, spec.points, first.inviteCode);
    const page = await open(who);
    await openYou(page);
    const card = page.locator(".taco-card");
    await expect(card.locator(".taco-level")).toHaveText(spec.name);
    await expect(card.locator("svg.taco-art")).toHaveAttribute("aria-label", `Taco level ${spec.level}: ${spec.name}`);
    await expect(card.locator("svg.taco-art .taco-layer")).toHaveCount(spec.level);
    await expect(card.getByRole("progressbar")).toHaveAttribute("aria-valuenow", String(spec.percent));
    await expect(card.getByRole("progressbar")).toHaveAttribute("aria-valuemin", "0");
    await expect(card.getByRole("progressbar")).toHaveAttribute("aria-valuemax", "100");
    await expect(card.locator(".taco-points")).toHaveText(spec.points === 1 ? "1 point" : `${spec.points} points`);
    await expect(card.locator(".taco-next")).toHaveText(spec.line);
    await expect(page.locator(".toast")).toHaveCount(0);
    await shot(page, `level-${spec.level}-you.png`);
    if (spec.level === 3) {
      await openYouSection(page, "Profile");
      await expect(page.locator(".taco-card .taco-level")).toHaveText("Cheese");
      await shot(page, "level-3-profile.png");
    }
    await page.context().close();
  }
});

test("the taco fits every phone size and the desktop width", async () => {
  const who = await person("Wide", 120, (await person("Host", 0)).inviteCode);
  for (const [width, height] of [...SIZES, [1280, 800]] as const) {
    const page = await open(who, width, height);
    await openYou(page);
    await expect(page.locator(".taco-card .taco-level")).toHaveText("Fully loaded");
    const box = await page.locator(".taco-card").boundingBox();
    assert.ok(box && box.x >= 0 && box.x + box.width <= width, `${width}px card inside the screen`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 0, `${width}px has no sideways scroll`);
    await shot(page, `fits-${width}.png`);
    await page.context().close();
  }
});

test("joining an event that has started levels you up once, with a toast that does not come back", async () => {
  const host = await person("Hosty", 0);
  const guest = await person("Guesty", 2, host.inviteCode);
  const page = await open(guest);
  await openYou(page);
  await expect(page.locator(".taco-card .taco-level")).toHaveText("Empty shell");
  await expect(page.locator(".toast")).toHaveCount(0);

  const social = await hangry.call("POST", "/api/socials", host.token, { note: "Coffee on the steps" });
  await hangry.call("POST", `/api/socials/${social.social.id}/reply`, guest.token, { reply: "in" });

  const toast = page.locator(".toast", { hasText: "Level up" });
  await expect(toast).toHaveText("Level up! Your taco got Meat", { timeout: 15_000 });
  await expect(page.locator(".taco-card .taco-level")).toHaveText("Meat");
  await shot(page, "level-up-toast.png");
  await expect(toast).toHaveCount(0, { timeout: 8_000 });

  await page.reload();
  await page.locator(".tabbar").waitFor();
  await openYou(page);
  await expect(page.locator(".taco-card .taco-level")).toHaveText("Meat");
  await page.waitForTimeout(4_000);
  await expect(page.locator(".toast", { hasText: "Level up" })).toHaveCount(0);
  await page.context().close();
});

test("a first load at a high level is silent", async () => {
  const host = await person("Quiet host", 0);
  const veteran = await person("Veteran", 20, host.inviteCode);
  const page = await open(veteran);
  await openYou(page);
  await expect(page.locator(".taco-card .taco-level")).toHaveText("Cheese");
  await page.waitForTimeout(1_500);
  await expect(page.locator(".toast", { hasText: "Level up" })).toHaveCount(0);
  await page.context().close();
});

test("a level drop as old points leave the window shows no toast and stores the lower level", async () => {
  const host = await person("Drop host", 0);
  const slipper = await person("Slipper", 9, host.inviteCode);
  const page = await open(slipper);
  await openYou(page);
  await expect(page.locator(".taco-card .taco-level")).toHaveText("Lettuce");
  hangry.db.prepare("UPDATE taco_points SET earned_at = ? WHERE user_id = ?").run(Date.now() - 90 * 24 * 60 * 60 * 1000, slipper.id);
  await page.reload();
  await page.locator(".tabbar").waitFor();
  await openYou(page);
  await expect(page.locator(".taco-card .taco-level")).toHaveText("Empty shell");
  await page.waitForTimeout(1_500);
  await expect(page.locator(".toast")).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("fn_taco_level_seen"))).toBe("0");
  await page.context().close();
});

test("the circle member list shows a level badge next to people with a taco", async () => {
  const host = await person("Badge host", 0);
  await person("Badge friend", 9, host.inviteCode);
  const page = await open(host);
  await page.locator(".tabbar").getByRole("button", { name: "Circle", exact: true }).click();
  const row = page.locator(".member-row", { hasText: "Badge friend" });
  await expect(row.locator(".taco-badge")).toHaveText("Lv 2");
  await expect(row.locator(".taco-badge")).toHaveAttribute("aria-label", "Taco level 2: Lettuce");
  await expect(page.locator(".member-row", { hasText: "Badge host" }).locator(".taco-badge")).toHaveCount(0);
  await row.scrollIntoViewIfNeeded();
  await shot(page, "circle-badge.png");
  await page.context().close();
});
