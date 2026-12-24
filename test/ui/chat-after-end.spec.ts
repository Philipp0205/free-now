import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { flushChatNotices } from "../../src/chat/chat.js";
import { skipWhatsNew } from "./whats-new-seen.js";
import { UA, useHangry } from "./harness.js";
import { testEmail } from "../http.js";

// Tue 10 Nov 2026, 12:00 in Berlin. Server and browser share this clock.
const NOW = Date.parse("2026-11-10T11:00:00Z");
const HOUR = 3_600_000;
const SHOT_DIR = path.resolve("test/ui/screenshots/chat-after-end");

const hangry = useHangry({ tz: "Europe/Berlin", now: () => NOW, beforeClose: () => flushChatNotices(true) });

async function open(width: number, height: number, token: string, circleId: string, scheme: "dark" | "light"): Promise<Page> {
  hangry.confirmEmails();
  const context = await hangry.browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, userAgent: UA, colorScheme: scheme });
  await skipWhatsNew(context);
  const page = await context.newPage();
  await page.clock.setFixedTime(NOW);
  await page.goto(`${hangry.baseUrl}/robots.txt`);
  await page.evaluate(({ value, circle }) => {
    localStorage.clear();
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_circle", circle);
    localStorage.setItem("fn_installed", "1");
    localStorage.setItem("fn_install_later", String(Date.now()));
  }, { value: token, circle: circleId });
  await page.goto(hangry.baseUrl);
  return page;
}

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, name), animations: "disabled" });
}

/** Alex and Bea, a live plan, a plan that ended two hours ago, one that ended three days ago, and a cancelled one. Fake data only. */
async function seed() {
  const alex = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Alex" });
  const circle = (await hangry.call("POST", "/api/circles", alex.token, { name: "Friends" })).circle;
  const bea = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Bea", code: circle.inviteCode });
  const plan = async (note: string, date: string): Promise<string> => (await hangry.call("POST", "/api/plans", bea.token, { note, date })).plan.id;
  const ended = await plan("Taco night", "2026-11-10");
  const stale = await plan("Old picnic", "2026-11-10");
  const cancelled = await plan("Cancelled brunch", "2026-11-12");
  await plan("Evening pizza", "2026-11-10");
  hangry.db.prepare("UPDATE plans SET at_time = '08:00', ends_at = ? WHERE id = ?").run(NOW - 2 * HOUR, ended);
  hangry.db.prepare("UPDATE plans SET for_date = '2026-11-07', at_time = '08:00', ends_at = ? WHERE id = ?").run(NOW - 72 * HOUR, stale);
  await hangry.call("DELETE", `/api/plans/${cancelled}`, bea.token);
  return { alex, circle };
}

for (const [width, height] of [[320, 568], [360, 640], [412, 915]] as const) {
  test(`a recently ended plan stays on Now with its chat open at ${width}px`, { timeout: 120_000 }, async () => {
    const { alex, circle } = await seed();
    const page = await open(width, height, alex.token, circle.id, "dark");
    try {
      const card = page.locator("article.card-ended", { hasText: "Taco night" });
      await card.waitFor();
      assert.equal((await card.locator(".ended-label").textContent())?.trim(), "Ended");
      assert.equal(await page.locator("article.card-ended", { hasText: "Old picnic" }).count(), 0, "after 48h it is off home");
      assert.equal(await page.locator("article", { hasText: "Cancelled brunch" }).count(), 0, "a cancelled plan is not on home");
      assert.equal(await card.getByRole("button", { name: "I'm in" }).count(), 0);
      assert.equal(await card.getByRole("button", { name: /^More for / }).count(), 0);
      const order = await page.locator("article.card h3").allTextContents();
      assert.ok(order.indexOf("Evening pizza") < order.indexOf("Taco night"), `live first: ${order}`);
      await card.scrollIntoViewIfNeeded();
      await shot(page, `home-ended-${width}.png`);

      await card.locator(".chat-row").click();
      await page.locator("#chat-input").waitFor();
      assert.equal(await page.getByText("This chat is closed.").count(), 0);
      await page.locator("#chat-input").fill("Thanks for hosting");
      await page.getByRole("button", { name: "Send" }).click();
      await page.locator(".chat-log", { hasText: "Thanks for hosting" }).waitFor();
      await shot(page, `chat-open-${width}.png`);
    } finally {
      await page.context().close();
    }
  });
}

test("compact home and the light scheme mute an ended plan, and its chat opens from the people sheet", { timeout: 120_000 }, async () => {
  const { alex, circle } = await seed();
  const page = await open(360, 640, alex.token, circle.id, "light");
  try {
    await page.locator("article.card-ended", { hasText: "Taco night" }).waitFor();
    await page.locator("article.card-ended", { hasText: "Taco night" }).scrollIntoViewIfNeeded();
    await shot(page, "home-ended-light.png");
    await page.locator("#home-layout-compact").click();
    const row = page.locator(".compact-row.compact-ended", { hasText: "Taco night" });
    await row.waitFor();
    assert.match((await row.locator(".compact-when").textContent()) || "", /Ended/);
    await shot(page, "home-ended-compact.png");
    await row.click();
    const sheet = page.getByRole("dialog", { name: "People joining" });
    assert.equal(await sheet.getByRole("button", { name: "I'm in" }).count(), 0);
    assert.equal(await sheet.getByRole("button", { name: "End plan" }).count(), 0);
    await sheet.locator(".chat-row").click();
    await page.locator("#chat-input").waitFor();
  } finally {
    await page.context().close();
  }
});
