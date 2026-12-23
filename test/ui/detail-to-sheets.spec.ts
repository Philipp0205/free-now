import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import type { Page } from "playwright-core";
import type { PushPayload, PushSender, PushSubscription } from "../../src/app-kit/web-push.ts";
import { skipWhatsNew } from "./whats-new-seen.js";
import { SIZES, UA, dismissPaymentReminder, useHangry } from "./harness.js";
import { testEmail } from "../http.js";

// Fake people only. Screenshots go to test/ui/screenshots (gitignored).
const SHOT_DIR = path.resolve("test/ui/screenshots/detail-to-sheets");
// Tue 10 Nov 2026, 11:00 UTC. Server and browser share this clock.
const NOW = Date.parse("2026-11-10T11:00:00Z");
const DAY = "2026-11-10";
const MINUTE = 60_000;
const LONG = "Meet at the side door and bring a jacket. ".repeat(6).trim();
const push: PushSender = { async send(_subscription: PushSubscription, _payload: PushPayload) {} };
const hangry = useHangry({ tz: "UTC", now: () => NOW, push });
const call = hangry.call;

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`), animations: "disabled" });
}

/** Alex hosts; Bea (+2 guests) is in, Cam is maybe, Dana can't. Bea has a push subscription. */
async function seed(tag: string) {
  const alex = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Alex" });
  const circle = (await call("POST", "/api/circles", alex.token, { name: "Friends" })).circle;
  const join = (name: string) => call("POST", "/api/auth/start", undefined, { email: testEmail(), name, code: circle.inviteCode });
  const bea = await join("Bea");
  const cam = await join("Cam");
  const dana = await join("Dana");
  hangry.confirmEmails();
  await call("POST", "/api/push/subscribe", bea.token, { endpoint: `https://push.example/${tag}`, keys: { p256dh: "p", auth: "a" } });
  const plan = (await call("POST", `/api/plans?circle=${circle.id}`, alex.token, {
    note: `Picnic ${tag}`, description: LONG, place: "Hall", date: DAY, time: "15:00",
  })).plan;
  const social = (await call("POST", `/api/socials?circle=${circle.id}`, alex.token, { note: `Ramen ${tag}` })).social;
  for (const [route, id] of [["plans", plan.id], ["socials", social.id]]) {
    await call("POST", `/api/${route}/${id}/reply?circle=${circle.id}`, bea.token, { reply: "in", guests: 2 });
    await call("POST", `/api/${route}/${id}/reply?circle=${circle.id}`, cam.token, { reply: "maybe" });
    await call("POST", `/api/${route}/${id}/reply?circle=${circle.id}`, dana.token, { reply: "declined" });
  }
  return { alex, bea, circle, plan, social };
}

async function phone(token: string, circleId: string, width = 360, height = 640, start = "/"): Promise<Page> {
  const context = await hangry.browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, userAgent: UA });
  await skipWhatsNew(context);
  await context.addInitScript(([value, circle]) => {
    localStorage.setItem("fn_install_later", String(Date.now()));
    localStorage.setItem("fn_installed", "1");
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_circle", circle);
  }, [token, circleId]);
  const page = await context.newPage();
  await page.clock.setFixedTime(NOW);
  await page.goto(`${hangry.baseUrl}${start}`);
  await page.getByRole("heading", { name: "Now", exact: true, level: 1 }).waitFor();
  await dismissPaymentReminder(page);
  return page;
}

const sheetOf = (page: Page) => page.getByRole("dialog", { name: "People joining", exact: true });

test("tapping a plan or a social card opens People joining and never a Details dialog", { timeout: 180_000 }, async () => {
  const { alex, circle, plan, social } = await seed("cards");
  for (const [width, height] of SIZES) {
    const page = await phone(alex.token, circle.id, width, height);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    try {
      for (const [kind, id] of [["plan", plan.id], ["social", social.id]] as const) {
        const card = page.locator(`.card[data-${kind}="${id}"]`);
        await card.getByRole("button", { name: "Show people joining" }).click();
        const sheet = sheetOf(page);
        await expect(sheet).toBeVisible();
        await expect(page.getByRole("dialog", { name: "Details" })).toHaveCount(0);
        await expect(sheet.locator(".members-count")).toHaveText("4 coming");
        await expect(sheet.getByText("Alex · host", { exact: true })).toBeVisible();
        await expect(sheet.getByText("Bea · +2 is in", { exact: true })).toBeVisible();
        await expect(sheet.getByText("Cam is maybe", { exact: true })).toBeVisible();
        await expect(sheet.getByText("Dana can't", { exact: true })).toBeVisible();
        await expect(sheet.getByLabel("Bringing guests")).toBeVisible();
        const box = (await sheet.boundingBox())!;
        expect(box.y).toBeGreaterThan(0);
        if (width === 360) await shot(page, `${kind}-people`);
        await sheet.getByRole("button", { name: "Close" }).click();
        await expect(sheet).toHaveCount(0);
      }
      assert.deepEqual(errors, [], `no page errors at ${width}x${height}`);
    } finally {
      await page.context().close();
    }
  }
});

test("a long plan description expands on the card and opens no sheet", { timeout: 120_000 }, async () => {
  const { alex, circle, plan } = await seed("desc");
  const page = await phone(alex.token, circle.id);
  try {
    const desc = page.locator(`.card-plan[data-plan="${plan.id}"] .plan-desc`);
    await expect(desc).not.toHaveClass(/\bopen\b/);
    await desc.click({ position: { x: 10, y: 5 } });
    await expect(desc).toHaveClass(/\bopen\b/);
    await expect(desc).toHaveAttribute("aria-expanded", "true");
    await expect(desc).toHaveText(LONG);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await shot(page, "description-open");
  } finally {
    await page.context().close();
  }
});

test("People joining holds the price and who paid for a paid event, and the delivery line for the host", { timeout: 120_000 }, async () => {
  const { alex, bea, circle, plan } = await seed("paid");
  await call("PATCH", `/api/plans/${plan.id}?circle=${circle.id}`, alex.token, { price: "12.50" });
  const host = await phone(alex.token, circle.id);
  try {
    await host.locator(`.card-plan[data-plan="${plan.id}"]`).getByRole("button", { name: "Show people joining" }).click();
    const sheet = sheetOf(host);
    await expect(sheet.getByText(/€12\.50 per person · Alex collects/)).toBeVisible();
    await expect(sheet.getByRole("group", { name: "Who paid" })).toBeVisible();
    const delivery = sheet.getByRole("button", { name: /^Delivered to \d+ of \d+$/ });
    await expect(delivery).toBeVisible();
    await shot(host, "paid-host");
    await delivery.click();
    await expect(host.getByRole("dialog", { name: "Push delivery" })).toBeVisible();
  } finally {
    await host.context().close();
  }
  const guest = await phone(bea.token, circle.id);
  try {
    await guest.locator(`.card-plan[data-plan="${plan.id}"]`).getByRole("button", { name: "Show people joining" }).click();
    const sheet = sheetOf(guest);
    await expect(sheet.getByText(/€12\.50 per person/)).toBeVisible();
    await expect(sheet.getByRole("group", { name: "Who paid" })).toBeVisible();
    await expect(sheet.getByRole("button", { name: /^Delivered to/ })).toHaveCount(0);
  } finally {
    await guest.context().close();
  }
});

test("the chat title opens People joining on top of the chat and keeps the scroll", { timeout: 120_000 }, async () => {
  const { alex, circle, plan } = await seed("chat");
  for (let n = 1; n <= 24; n += 1) {
    await call("POST", `/api/plans/${plan.id}/chat?circle=${circle.id}`, alex.token, { text: `Message number ${n} about the plan` });
  }
  const page = await phone(alex.token, circle.id);
  try {
    await page.locator(`.card-plan[data-plan="${plan.id}"] .chat-row`).click();
    await page.locator(".chat-screen").waitFor();
    await page.locator(".chat-msg", { hasText: "Message number 24" }).waitFor();
    await page.locator("#chat-log").evaluate((node) => { node.scrollTop = 140; });
    await page.waitForFunction(() => document.querySelector("#chat-log")!.scrollTop === 140);
    await page.getByRole("button", { name: "Event details" }).click();
    const sheet = sheetOf(page);
    await expect(sheet).toBeVisible();
    await expect(page.getByRole("dialog", { name: "Details" })).toHaveCount(0);
    await expect(sheet.getByText("Bea · +2 is in", { exact: true })).toBeVisible();
    await expect(page.locator(".chat-screen")).toHaveCount(1);
    assert.equal(await page.locator("#chat-log").evaluate((node) => node.scrollTop), 140);
    await shot(page, "chat-people");
    await sheet.getByRole("button", { name: "Close" }).click();
    await expect(sheet).toHaveCount(0);
    await expect(page.locator(".chat-screen")).toHaveCount(1);
    assert.equal(await page.locator("#chat-log").evaluate((node) => node.scrollTop), 140);
  } finally {
    await page.context().close();
  }
});

test("a compact row and a calendar row open People joining with the when line, description and place", { timeout: 120_000 }, async () => {
  const { alex, circle, plan, social } = await seed("rows");
  const page = await phone(alex.token, circle.id);
  try {
    await page.evaluate(() => localStorage.setItem("fn_compact_home", "1"));
    await page.reload();
    await page.locator(`.compact-row[data-plan="${plan.id}"]`).click();
    const sheet = sheetOf(page);
    await expect(sheet).toBeVisible();
    await expect(sheet.locator(".detail-when")).toContainText("15:00 · Alex");
    await expect(sheet.locator(".detail-desc")).toHaveText(LONG);
    await expect(sheet.locator(".detail-place")).toHaveText("Hall");
    await expect(sheet.getByText("Bea · +2 is in", { exact: true })).toBeVisible();
    await shot(page, "compact-row-sheet");
    await sheet.getByRole("button", { name: "Close" }).click();
    await page.locator(`.compact-row[data-social="${social.id}"]`).click();
    await expect(sheet.locator(".detail-when")).toContainText("Alex");
    await expect(sheet.locator(".detail-desc")).toHaveCount(0);
    await sheet.getByRole("button", { name: "Close" }).click();

    await page.locator(".tabbar").getByRole("button", { name: "Events" }).click();
    await page.getByRole("button", { name: "Calendar" }).click();
    await page.locator(".cal-event", { hasText: "Picnic rows" }).click();
    await expect(sheet.locator(".detail-when")).toContainText("15:00 · Alex");
    await expect(sheet.locator(".detail-desc")).toHaveText(LONG);
    await expect(sheet.locator(".detail-place")).toHaveText("Hall");
    await shot(page, "calendar-row-sheet");
  } finally {
    await page.context().close();
  }
});

test("the Taco moment push link opens People joining with the Snap photo button", { timeout: 120_000 }, async () => {
  const { alex, bea, circle } = await seed("taco");
  const made = (await call("POST", `/api/plans?circle=${circle.id}`, alex.token, { note: "Supper taco", place: "Hall", date: DAY, time: "15:00" })).plan;
  await call("POST", `/api/plans/${made.id}/join?circle=${circle.id}`, bea.token, {});
  hangry.db.prepare("UPDATE plans SET at_time = '10:00' WHERE id = ?").run(made.id);
  hangry.db.prepare("INSERT INTO plan_moments (plan_id, moment_at) VALUES (?, ?)").run(made.id, NOW - MINUTE);
  const page = await phone(alex.token, circle.id, 360, 640, `/?plan=${made.id}&moment=1`);
  try {
    const sheet = sheetOf(page);
    await expect(sheet).toBeVisible();
    await expect(page.getByRole("dialog", { name: "Details" })).toHaveCount(0);
    await expect(sheet.locator(".moment-banner")).toContainText("Taco moment");
    await expect(sheet.locator("#moment-snap")).toHaveText("Snap photo");
    await shot(page, "moment-link");
  } finally {
    await page.context().close();
  }
});
