import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import type { Page } from "playwright-core";
import { awardTacoPoints } from "../../src/social/taco.js";
import { UA, testEmail, useHangry } from "./harness.js";
import { skipWhatsNew } from "./whats-new-seen.js";

const SHOT_DIR = path.resolve("test/ui/screenshots/taco-explainer");
const hangry = useHangry();
const HOUR = 60 * 60 * 1000;

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, name), animations: "disabled" });
}

/** Ana hosts "Taco night" that just started and Bea is in. Points are recorded but no new taco line is posted; two old lines (from before circle heat) are in the circle chat. */
async function seeded() {
  const stamp = Math.random().toString(36).slice(2, 8);
  const ana = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Ana" });
  const { circle } = await hangry.call("POST", "/api/circles", ana.token, { name: "Friends" });
  const bea = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Bea", code: circle.inviteCode });
  const now = Date.now();
  hangry.db.prepare("INSERT INTO socials (id, circle_id, creator_id, created_at, expires_at, last_notified_at, starts_at, note) VALUES (?, ?, ?, ?, ?, ?, ?, 'Taco night')")
    .run(`taco-night-${stamp}`, circle.id, ana.user.id, now - 3 * HOUR, now + 6 * HOUR, now, now - HOUR);
  hangry.db.prepare("INSERT INTO social_joins (social_id, user_id, joined_at, reply) VALUES (?, ?, ?, 'coming')").run(`taco-night-${stamp}`, bea.user.id, now);
  hangry.db.prepare("INSERT INTO chats (id, circle_id, kind, ref_id, host_id, title, created_at, last_push_at) VALUES (?, ?, 'circle', '', NULL, 'Circle chat', ?, 0) ON CONFLICT(circle_id, kind, ref_id) DO NOTHING").run(`chat-${stamp}`, circle.id, now);
  const chat = hangry.db.prepare("SELECT id FROM chats WHERE circle_id = ? AND kind = 'circle' AND ref_id = ''").get(circle.id) as { id: string };
  const old = hangry.db.prepare("INSERT INTO messages (id, chat_id, user_id, body, kind, created_at) VALUES (?, ?, ?, ?, 'taco', ?)");
  old.run(`old-points-${stamp}`, chat.id, ana.user.id, JSON.stringify({ text: "Ana +4 for hosting Taco night", type: "points", level: 1, name: "Mild", points: 4 }), now - 2 * HOUR);
  old.run(`old-level-${stamp}`, chat.id, ana.user.id, JSON.stringify({ text: "Ana reached level 1 · Mild", type: "level", level: 1, name: "Mild", points: 0 }), now - 2 * HOUR + 1);
  awardTacoPoints(hangry.db, now, new Date(now).toISOString().slice(0, 10));
  return { bea, circleId: circle.id as string };
}

async function open(who: { bea: { token: string }; circleId: string }, scheme: "dark" | "light"): Promise<Page> {
  const context = await hangry.browser.newContext({ viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true, userAgent: UA, colorScheme: scheme });
  await skipWhatsNew(context);
  await context.addInitScript(([value, circle]) => {
    localStorage.setItem("fn_install_later", String(Date.now()));
    localStorage.setItem("fn_installed", "1");
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_circle", circle);
  }, [who.bea.token, who.circleId]);
  const page = await context.newPage();
  await page.goto(hangry.baseUrl);
  await page.locator(".tabbar").waitFor();
  return page;
}

/** A touch held on a line, the way a thumb opens the reaction bar. */
async function longPress(page: Page, locator: ReturnType<Page["locator"]>) {
  const box = (await locator.boundingBox())!;
  const point = { x: Math.round(box.x + 10), y: Math.round(box.y + box.height / 2) };
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
  await page.waitForTimeout(600);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
}

for (const scheme of ["dark", "light"] as const) {
  test(`old taco lines in the circle chat still show, take a reaction, make no new lines and leave no unread badge (${scheme})`, async () => {
    const who = await seeded();
    const page = await open(who, scheme);
    await expect(page.locator(".tabbar .badge")).toHaveCount(0);
    await page.locator(".tabbar").getByRole("button", { name: "Chat", exact: true }).click();
    const log = page.locator("#chat-log");
    const points = log.locator(".chat-sys-row", { hasText: "Ana +4 for hosting Taco night" });
    const level = log.locator(".chat-sys-row", { hasText: "Ana reached level 1 · Mild" });
    await expect(points).toBeVisible();
    await expect(level).toBeVisible();
    await expect(log.locator(".chat-taco")).toHaveCount(2, { timeout: 3000 });
    await expect(level.locator(".chat-taco-badge svg.taco-art")).toHaveAttribute("aria-label", "Taco level 1: Mild");
    await expect(points.locator(".chat-taco-badge")).toHaveCount(0);
    await shot(page, `chat-lines-${scheme}.png`);

    await longPress(page, points.locator(".chat-system span").first());
    await points.locator(".react-bar").waitFor();
    await page.waitForTimeout(750);
    const reacted = page.waitForResponse((response) => response.url().includes("/reactions") && response.request().method() === "POST");
    await points.getByRole("button", { name: "React 🔥", exact: true }).tap();
    expect((await reacted).status()).toBe(200);
    await expect(points.locator('.react-pill[data-emoji="🔥"]')).toBeVisible();
    await shot(page, `chat-reaction-${scheme}.png`);
    await page.context().close();
  });
}
