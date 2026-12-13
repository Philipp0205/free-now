import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import type { Page } from "playwright-core";
import { UA, testEmail, useHangry } from "./harness.js";
import { skipWhatsNew } from "./whats-new-seen.js";

const SHOT_DIR = path.resolve("test/ui/screenshots/taco-chat-hidden");
const hangry = useHangry();
const HOUR = 60 * 60 * 1000;

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, name), animations: "disabled" });
}

/** Ana and Bea in a circle. The circle chat has one real line from Ana and two old taco lines (kept rows, no longer shown). */
async function seeded() {
  const stamp = Math.random().toString(36).slice(2, 8);
  const ana = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Ana" });
  const { circle } = await hangry.call("POST", "/api/circles", ana.token, { name: "Friends" });
  const bea = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Bea", code: circle.inviteCode });
  await hangry.call("POST", "/api/circles/chat", ana.token, { text: "Hello from Ana" });
  const chat = hangry.db.prepare("SELECT id FROM chats WHERE circle_id = ? AND kind = 'circle' AND ref_id = ''").get(circle.id) as { id: string };
  const now = Date.now();
  const old = hangry.db.prepare("INSERT INTO messages (id, chat_id, user_id, body, kind, created_at) VALUES (?, ?, ?, ?, 'taco', ?)");
  old.run(`old-points-${stamp}`, chat.id, ana.user.id, JSON.stringify({ text: "Ana +4 for hosting Taco night", type: "points", level: 1, name: "Mild", points: 4 }), now + HOUR);
  old.run(`old-level-${stamp}`, chat.id, ana.user.id, JSON.stringify({ text: "Ana reached level 1 · Mild", type: "level", level: 1, name: "Mild", points: 0 }), now + HOUR + 1);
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

for (const scheme of ["dark", "light"] as const) {
  test(`old taco lines are hidden in the circle chat and leave no unread badge (${scheme})`, async () => {
    const who = await seeded();
    const page = await open(who, scheme);
    await page.locator(".tabbar").getByRole("button", { name: /^Chat/ }).click();
    const log = page.locator("#chat-log");
    await expect(log.getByText("Hello from Ana")).toBeVisible();
    await expect(log.getByText(/for hosting Taco night|reached level/)).toHaveCount(0);
    await expect(log.locator(".chat-sys-row")).toHaveCount(0);
    await shot(page, `chat-${scheme}.png`);
    await page.context().close();
  });
}
