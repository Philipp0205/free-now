import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { skipWhatsNew } from "./whats-new-seen.js";
import { UA, useHangry } from "./harness.js";
import { testEmail } from "../http.js";

// Fake people and messages only. Screenshots go to test/ui/screenshots/reactions-checks (gitignored).
const shotsDir = path.resolve("test/ui/screenshots/reactions-checks");
const hangry = useHangry({ tz: "UTC" });
const [width, height] = [360, 640];

const CHECKS = [
  { search: "check mark button", label: ", check mark button," },
  { search: "check mark", label: ", check mark," },
  { search: "check box", label: ", check box with check," },
];

async function longPress(page: Page, selector: string) {
  const box = await page.locator(selector).boundingBox();
  assert.ok(box, "message is on screen");
  const point = { x: Math.round(box.x + 20), y: Math.round(box.y + box.height / 2) };
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
  await page.waitForTimeout(600);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
}

const reactionPost = (page: Page) => page.waitForResponse((response) => response.url().includes("/reactions") && response.request().method() === "POST");

async function seed() {
  const alex = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Alex" });
  const { circle } = await hangry.call("POST", "/api/circles", alex.token, { name: "Friends" });
  const ada = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Ada", code: circle.inviteCode });
  hangry.confirmEmails();
  return { alex, ada };
}

async function openApp(token: string) {
  const context = await hangry.browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, userAgent: UA });
  await skipWhatsNew(context);
  await context.addInitScript((value) => {
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_install_later", String(Date.now()));
  }, token);
  const page = await context.newPage();
  await page.goto(hangry.baseUrl);
  await page.locator(".tabbar").waitFor();
  return page;
}

/** Reacts to the message with each check mark through the + picker and expects a 200, a pill and no error toast. */
async function reactWithChecks(page: Page, kind: string) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  fs.mkdirSync(shotsDir, { recursive: true });
  const row = page.locator(".chat-msg", { hasText: "Dinner is sorted" });
  await row.waitFor();
  await page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => null))));
  await page.waitForTimeout(500);
  for (const [index, check] of CHECKS.entries()) {
    await longPress(page, ".chat-msg:has-text('Dinner is sorted') p");
    const bar = row.locator(".react-bar");
    await bar.waitFor();
    await page.waitForTimeout(750);
    await bar.locator(".react-more").tap();
    const picker = row.locator("emoji-picker");
    await picker.waitFor();
    const search = picker.locator("input.search");
    await search.tap();
    await search.pressSequentially(check.search);
    const button = picker.locator(`button.emoji[aria-label*="${check.label}"]`).first();
    await button.waitFor({ timeout: 10_000 });
    const added = reactionPost(page);
    await button.tap();
    const response = await added;
    assert.equal(response.status(), 200, `${kind} ${check.label}`);
    await row.locator(".react-pill").nth(index).waitFor();
    assert.equal(await row.locator(".react-pill").count(), index + 1, `${kind} ${check.label} adds one pill`);
    assert.equal(await page.locator(".toast").count(), 0, `${kind} ${check.label}: no error toast`);
    await page.waitForTimeout(750);
  }
  await page.screenshot({ path: path.join(shotsDir, `${kind}-${width}x${height}.png`) });
  assert.deepEqual(errors, []);
}

test("the three check marks react in the circle chat from the + picker", { timeout: 150_000 }, async () => {
  const { alex, ada } = await seed();
  await hangry.call("POST", "/api/circles/chat", ada.token, { text: "Dinner is sorted" });
  const page = await openApp(alex.token);
  try {
    await page.locator(".tabbar").getByRole("button", { name: /^Chat/ }).click();
    await reactWithChecks(page, "circle");
  } finally {
    await page.context().close();
  }
});

test("the three check marks react in an event chat from the + picker", { timeout: 150_000 }, async () => {
  const { alex, ada } = await seed();
  const social = await hangry.call("POST", "/api/socials", ada.token, { note: "Ramen" });
  await hangry.call("POST", `/api/socials/${social.social.id}/reply`, alex.token, { reply: "in" });
  await hangry.call("POST", `/api/socials/${social.social.id}/chat`, ada.token, { text: "Dinner is sorted" });
  const page = await openApp(alex.token);
  try {
    await page.locator("article", { has: page.locator("h3", { hasText: "Ramen" }) }).locator(".chat-row").click();
    await page.locator(".chat-screen").waitFor();
    await reactWithChecks(page, "event");
  } finally {
    await page.context().close();
  }
});

test("the three check marks react in a private message from the + picker", { timeout: 150_000 }, async () => {
  const { alex, ada } = await seed();
  await hangry.call("POST", `/api/dms/${alex.user.id}/chat`, ada.token, { text: "Dinner is sorted" });
  const page = await openApp(alex.token);
  try {
    await page.locator(".tabbar").getByRole("button", { name: /^Chat/ }).click();
    await page.getByRole("button", { name: /^Private messages/ }).click();
    await page.locator(".dm-row", { hasText: "Ada" }).click();
    await reactWithChecks(page, "dm");
  } finally {
    await page.context().close();
  }
});
