import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { skipWhatsNew } from "./whats-new-seen.js";
import { UA, useHangry } from "./harness.js";
import { testEmail } from "../http.js";

const SHOT_DIR = path.resolve("test/ui/screenshots/notif-polish");
const hangry = useHangry();
const { call } = hangry;

/** How long the next POST /api/notifications/read stays in flight. */
let readDelay = 1200;

async function phone(token: string, circleId: string) {
  const context = await hangry.browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, userAgent: UA });
  await skipWhatsNew(context);
  await context.addInitScript(([value, circle]) => {
    localStorage.setItem("fn_install_later", String(Date.now()));
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_circle", circle);
  }, [token, circleId]);
  await context.route("https://*.tile.openstreetmap.org/**", (route) => route.fulfill({ status: 204, body: "" }));
  await context.route("**/api/notifications/read*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, readDelay));
    await route.continue();
  });
  return context.newPage();
}

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

const bell = (page: Page) => page.locator(".screen-head button.icon-btn[aria-label^='Alerts']").first();
const alertsTitle = (page: Page) => page.locator("h1.screen-title", { hasText: /^Alerts$/ });
const switcher = (page: Page) => page.locator(".screen-head .circle-switch-btn");
const markAll = (page: Page) => page.locator("button.mark-all-read");
const tab = (page: Page, name: string) => page.locator("nav.tabbar").getByRole("button", { name, exact: true });

/** Two circles for the user, a friend in the first one. Returns what the specs need. */
async function seed(verified: boolean) {
  const user = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Uma" });
  const { circle } = await call("POST", "/api/circles", user.token, { name: "Lunch club" });
  await call("POST", "/api/circles", user.token, { name: "Hike crew" });
  const friend = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Finn", code: circle.inviteCode });
  if (verified) hangry.db.prepare("UPDATE users SET email_verified_at = ? WHERE id = ?").run(Date.now(), user.user.id);
  return { user, friend, circle };
}

async function boxes(page: Page) {
  const box = async (locator: ReturnType<typeof bell>) => (await locator.boundingBox())!;
  return { bell: await box(bell(page)), switcher: await box(switcher(page)) };
}

function assertSame(a: Awaited<ReturnType<typeof boxes>>, b: Awaited<ReturnType<typeof boxes>>, where: string) {
  for (const key of ["bell", "switcher"] as const) {
    // Position only: the switcher gets narrower when its unread dot clears on open, which is not a jump.
    for (const field of ["x", "y"] as const) {
      assert.ok(Math.abs(a[key][field] - b[key][field]) <= 0.5, `${where}: ${key}.${field} ${a[key][field]} vs ${b[key][field]}`);
    }
  }
}

async function checkTabs(page: Page, label: string) {
  for (const name of ["Now", "Events", "Circle", "You"]) {
    await tab(page, name).click();
    await page.locator(`nav.tabbar button[aria-current='page']`, { hasText: name }).waitFor();
    await switcher(page).waitFor();
    if (name === "Now") await page.locator(".wrapped-entry").waitFor({ state: "visible" });
    const before = await boxes(page);
    await bell(page).click();
    await alertsTitle(page).waitFor();
    await page.waitForTimeout(400);
    assertSame(before, await boxes(page), `${label} ${name}`);
    await shot(page, `${label}-${name.toLowerCase()}-alerts`);
    await bell(page).click();
    await alertsTitle(page).waitFor({ state: "detached" });
  }
}

test("the bell and the circle switcher stay put when Alerts opens, from every tab", { timeout: 180_000 }, async () => {
  const { user, friend, circle } = await seed(true);
  await call("POST", `/api/socials?circle=${circle.id}`, friend.token, { note: "Coffee now" });
  const page = await phone(user.token, circle.id);
  try {
    await page.clock.setFixedTime(Date.parse("2026-12-08T11:00:00Z"));
    await page.goto(hangry.baseUrl);
    await switcher(page).waitFor();
    await page.locator(".wrapped-entry").waitFor();
    assert.equal(await page.getByText("Confirm your email").count(), 0);
    await checkTabs(page, "verified");
  } finally {
    await page.context().close();
  }
});

test("the bell and the circle switcher stay put with the Confirm your email notice above", { timeout: 180_000 }, async () => {
  const { user, friend, circle } = await seed(false);
  await call("POST", `/api/socials?circle=${circle.id}`, friend.token, { note: "Tea now" });
  const page = await phone(user.token, circle.id);
  try {
    await page.clock.setFixedTime(Date.parse("2026-12-08T11:00:00Z"));
    await page.goto(hangry.baseUrl);
    await switcher(page).waitFor();
    await page.locator(".wrapped-entry").waitFor();
    await page.getByText("Confirm your email").first().waitFor();
    await checkTabs(page, "notice");
  } finally {
    await page.context().close();
  }
});

test("Mark all as read: absent with no alerts, disabled when read, enabled for a new unread alert", { timeout: 180_000 }, async () => {
  const { user, friend, circle } = await seed(true);
  const empty = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Eve" });
  const emptyCircle = (await call("POST", "/api/circles", empty.token, { name: "Quiet" })).circle;
  hangry.db.prepare("UPDATE users SET email_verified_at = ? WHERE id = ?").run(Date.now(), empty.user.id);
  await call("POST", `/api/socials?circle=${circle.id}`, friend.token, { note: "Coffee now" });
  const page = await phone(user.token, circle.id);
  const reads: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().includes("/api/notifications/read")) reads.push(request.url());
  });
  try {
    readDelay = 1200;
    await page.goto(hangry.baseUrl);
    await bell(page).locator(".badge").waitFor({ timeout: 10_000 });
    await bell(page).click();
    await page.locator(".alert-card .unread").first().waitFor();
    assert.equal(await markAll(page).isVisible(), true);
    assert.equal(await markAll(page).isEnabled(), true);
    await shot(page, "1-unread-enabled");

    // Viewing does not read anything: the badge and the dots stay until the button is pressed.
    assert.ok((await page.locator(".alert-card .unread").count()) >= 1);
    assert.equal(await bell(page).locator(".badge").count(), 1);
    assert.equal(await markAll(page).isEnabled(), true);
    const first = reads.length;
    await markAll(page).click();
    await bell(page).locator(".badge").waitFor({ state: "detached", timeout: 10_000 });
    assert.ok(reads.length > first, "the read request was sent");
    assert.equal(await page.locator(".alert-card .unread").count(), 0);
    await markAll(page).waitFor();
    assert.equal(await markAll(page).isDisabled(), true);
    await shot(page, "2-seen-disabled");

    // A new alert arrives while Alerts is open: the button is enabled again.
    await call("POST", `/api/plans?circle=${circle.id}`, friend.token, { note: "Late snack" });
    await page.locator(".alert-card .unread").first().waitFor({ timeout: 15_000 });
    assert.equal(await markAll(page).isEnabled(), true);
    await shot(page, "3-new-unread-enabled");

    const rows = await page.locator(".alert-card").count();
    const sent = reads.length;
    readDelay = 300;
    await markAll(page).click();
    await page.waitForFunction(() => document.querySelector(".screen-head .icon-btn[aria-label='Alerts']"), null, { timeout: 15_000 });
    assert.ok(reads.length > sent, "the read request was sent");
    assert.equal(await bell(page).getAttribute("aria-label"), "Alerts");
    assert.equal(await page.locator(".alert-card .unread").count(), 0);
    assert.equal(await page.locator(".alert-card").count(), rows, "rows stay on screen");
    await markAll(page).waitFor();
    assert.equal(await markAll(page).isDisabled(), true);
    await shot(page, "4-marked-disabled");
  } finally {
    await page.context().close();
  }

  const fresh = await phone(empty.token, emptyCircle.id);
  try {
    await fresh.goto(hangry.baseUrl);
    await bell(fresh).click();
    await fresh.getByText("When a friend is free, it shows up here.").waitFor();
    assert.equal(await markAll(fresh).count(), 0);
    await shot(fresh, "5-no-alerts-no-button");
  } finally {
    await fresh.context().close();
  }
});
