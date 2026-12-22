import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { flushChatNotices } from "../../src/chat/chat.js";
import { skipWhatsNew } from "./whats-new-seen.js";
import { SIZES, UA, useHangry } from "./harness.js";
import { testEmail } from "../http.js";

const SHOT_DIR = path.resolve("test/ui/screenshots/notif-seen");
const EMPTY = "When a friend is free, it shows up here.";

const hangry = useHangry({ beforeClose: () => flushChatNotices(true) });
const { call } = hangry;

async function phone(width: number, height: number, token: string, circleId: string) {
  const context = await hangry.browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, userAgent: UA });
  await skipWhatsNew(context);
  await context.addInitScript(([value, circle]) => {
    if (sessionStorage.getItem("ns_seeded")) return;
    sessionStorage.setItem("ns_seeded", "1");
    localStorage.setItem("fn_install_later", String(Date.now()));
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_circle", circle);
  }, [token, circleId]);
  await context.route("https://*.tile.openstreetmap.org/**", (route) => route.fulfill({ status: 204, body: "" }));
  // Slow reads keep the unread dots on screen long enough to assert them.
  await context.route("**/api/notifications/read*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1200));
    await route.continue();
  });
  return context.newPage();
}

async function dismiss(page: Page) {
  const later = page.locator(".sheet button.btn.ghost", { hasText: "Not now" });
  if (await later.waitFor({ timeout: 1500 }).then(() => true).catch(() => false)) await later.click();
}

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  const size = page.viewportSize()!;
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}-${size.width}x${size.height}.png`) });
}

const bell = (page: Page) => page.locator(".screen-head .icon-btn[aria-label^='Alerts']");

for (const [width, height] of SIZES) {
  test(`at ${width}: alerts stay unread until opened, read all or dismissed`, { timeout: 180_000 }, async () => {
    const finn = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Finn" });
    const circle = (await call("POST", "/api/circles", finn.token, { name: `Club ${width}` })).circle;
    const uma = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Uma", code: circle.inviteCode });
    // A plan, a free-now post, and a plan chat message for someone joining the plan.
    const plan = (await call("POST", `/api/plans?circle=${circle.id}`, finn.token, { note: "Pizza night", time: "19:30" })).plan;
    await call("POST", `/api/socials?circle=${circle.id}`, finn.token, { note: "Coffee now" });
    await call("POST", `/api/plans/${plan.id}/reply?circle=${circle.id}`, uma.token, { reply: "in" });
    await call("POST", `/api/plans/${plan.id}/chat?circle=${circle.id}`, uma.token, { text: "who is coming?" });
    await flushChatNotices(true);
    await new Promise((resolve) => setTimeout(resolve, 1100));
    await call("POST", `/api/plans/${plan.id}/chat?circle=${circle.id}`, finn.token, { text: "hello there" });
    await flushChatNotices(true);

    const page = await phone(width, height, uma.token, circle.id);
    try {
      await page.goto(hangry.baseUrl);
      await dismiss(page);
      await page.locator(".screen-head .badge").waitFor({ timeout: 10_000 });
      assert.equal(await bell(page).getAttribute("aria-label"), "Alerts, 3 unread");

      // Opening Alerts shows all three with unread dots. Viewing marks nothing read, also past a poll.
      await bell(page).click();
      await page.locator(".alert-card").nth(2).waitFor();
      assert.equal(await page.locator(".alert-card").count(), 3);
      assert.equal(await page.locator(".alert-card .unread").count(), 3);
      const texts = (await page.locator(".alert-card").allInnerTexts()).join(" | ");
      assert.ok(texts.includes("Pizza night") && texts.includes("Coffee now") && texts.includes("hello there"), texts);
      await shot(page, "1-open-unread");
      await page.waitForTimeout(4500);
      assert.equal(await page.locator(".alert-card").count(), 3);
      assert.equal(await page.locator(".alert-card .unread").count(), 3);
      assert.equal(await bell(page).getAttribute("aria-label"), "Alerts, 3 unread");
      await shot(page, "2-stays-unread-after-poll");

      // Leave with the bell and open again: unread alerts are still listed.
      await bell(page).click();
      await page.locator(".alert-card").first().waitFor({ state: "detached" });
      await bell(page).click();
      await page.locator(".alert-card").nth(2).waitFor();
      assert.equal(await page.locator(".alert-card .unread").count(), 3);

      // Mark all as read clears the dots and the badge, and the rows stay for this visit.
      await page.locator(".mark-all-read").click();
      await bell(page).locator(".badge").waitFor({ state: "detached", timeout: 10_000 });
      assert.equal(await page.locator(".alert-card .unread").count(), 0);
      assert.equal(await page.locator(".alert-card").count(), 3);

      // Leave and open again: read alerts are gone.
      await bell(page).click();
      await page.locator(".alert-card").first().waitFor({ state: "detached" });
      await bell(page).click();
      await page.getByText(EMPTY).waitFor();
      assert.equal(await page.locator(".alert-card").count(), 0);
      await shot(page, "3-next-open-empty");

      // A new alert shows alone, stays unread while viewed, and survives a reload.
      await bell(page).click();
      await call("POST", `/api/plans?circle=${circle.id}`, finn.token, { note: "Late snack" });
      await page.waitForFunction(() => document.querySelector(".screen-head .icon-btn[aria-label^='Alerts, 1 unread']"), null, { timeout: 10_000 });
      await bell(page).click();
      await page.locator(".alert-card").first().waitFor();
      assert.equal(await page.locator(".alert-card").count(), 1);
      assert.ok((await page.locator(".alert-card").first().innerText()).includes("Late snack"));
      await shot(page, "4-new-alert-alone");
      assert.equal(await bell(page).getAttribute("aria-label"), "Alerts, 1 unread");

      await page.reload();
      await dismiss(page);
      await bell(page).waitFor();
      assert.equal(await bell(page).getAttribute("aria-label"), "Alerts, 1 unread");
      await bell(page).click();
      await page.locator(".alert-card .unread").waitFor();
      assert.equal(await page.locator(".alert-card").count(), 1);
      await shot(page, "5-after-reload-still-unread");
    } finally {
      await page.context().close();
    }
  });
}
