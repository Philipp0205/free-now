import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { UA, testEmail, useHangry } from "./harness.js";

// Fake people and plans only. Screenshots go to test/ui/screenshots (gitignored).
const SHOT_DIR = path.resolve("test/ui/screenshots/wn-retired");

const hangry = useHangry({ tz: "UTC" });

type Entry = { id: string; title: string };
const ENTRIES = JSON.parse(fs.readFileSync(path.resolve("public/whats-new.json"), "utf8")) as Entry[];
const NEWEST = ENTRIES[0].id;

// This id was in whats-new.json once and was removed later, so it is not in the shipped list.
const RETIRED = "2026-11-21-birthday-buzz";

/** A host with a circle and a plan, whose seen What's new id (on the server) is `seen`. */
async function seed(seen: string) {
  const host = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Hana" });
  const circle = (await hangry.call("POST", "/api/circles", host.token, { name: "Update crew" })).circle;
  await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Finn", code: circle.inviteCode });
  const day = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  await hangry.call("POST", "/api/plans", host.token, { note: "Sushi night", date: day, time: "19:30" });
  await hangry.call("POST", "/api/me/whats-new", host.token, { id: seen });
  return host;
}

/** A phone context with the 3s poll off (test only). The local seen id is only seeded when not set yet. */
async function newContext(token: string, seen: string, serviceWorkers: "allow" | "block" = "allow") {
  const context = await hangry.browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, userAgent: UA, colorScheme: "dark", serviceWorkers });
  await context.addInitScript(({ value, seenId }) => {
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_installed", "1");
    localStorage.setItem("fn_install_later", String(Date.now()));
    if (!localStorage.getItem("fn_whats_new_seen")) localStorage.setItem("fn_whats_new_seen", seenId);
    const original = window.setInterval.bind(window);
    window.setInterval = ((handler: TimerHandler, ms?: number, ...args: unknown[]) => (
      ms === 3000 ? 0 : original(handler, ms, ...args)
    )) as typeof window.setInterval;
  }, { value: token, seenId: seen });
  await context.route("https://*.tile.openstreetmap.org/**", (route) => route.fulfill({ status: 204, body: "" }));
  return context;
}

const whatsNewDialog = (page: Page) => page.getByRole("dialog", { name: "What's new", exact: true });
const localSeen = (page: Page) => page.evaluate(() => localStorage.getItem("fn_whats_new_seen"));
const serverSeen = async (token: string) => (await hangry.call("GET", "/api/me", token)).user.whatsNewSeen;
const comeBack = (page: Page) => page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
const gotIt = (page: Page) => whatsNewDialog(page).getByRole("button", { name: "Got it", exact: true }).tap();

async function openPlain(page: Page) {
  await page.goto(hangry.baseUrl);
  await page.locator("nav.tabbar").waitFor();
}

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

test("retired seen id on the server and the phone: What's new opens, Got it catches both up", { timeout: 90_000 }, async () => {
  assert.ok(!ENTRIES.some((entry) => entry.id === RETIRED), "the id is gone from whats-new.json");
  const host = await seed(RETIRED);
  const context = await newContext(host.token, RETIRED);
  try {
    const page = await context.newPage();
    await openPlain(page);
    await whatsNewDialog(page).waitFor({ timeout: 15_000 });
    await gotIt(page);
    await whatsNewDialog(page).waitFor({ state: "detached" });
    assert.equal(await localSeen(page), NEWEST);
    for (let waited = 0; waited < 5000 && (await serverSeen(host.token)) !== NEWEST; waited += 250) await page.waitForTimeout(250);
    assert.equal(await serverSeen(host.token), NEWEST);
    await page.reload();
    await page.locator("nav.tabbar").waitFor();
    await page.waitForTimeout(3000);
    assert.equal(await whatsNewDialog(page).count(), 0, "no dialog on the next open");
  } finally {
    await context.close();
  }
});

test("retired seen id: the app comes back from the background after the changelog failed to load, and What's new opens", { timeout: 60_000 }, async () => {
  const host = await seed(RETIRED);
  // No worker, so page.route sees the changelog request.
  const context = await newContext(host.token, RETIRED, "block");
  try {
    const page = await context.newPage();
    await page.route("**/whats-new.json", (route) => route.abort());
    await openPlain(page);
    await page.waitForTimeout(2000);
    assert.equal(await whatsNewDialog(page).count(), 0, "nothing to show while the changelog is unreachable");
    await page.unroute("**/whats-new.json");
    await comeBack(page);
    await whatsNewDialog(page).waitFor({ timeout: 15_000 });
    await gotIt(page);
    await whatsNewDialog(page).waitFor({ state: "detached" });
    assert.equal(await localSeen(page), NEWEST);
  } finally {
    await context.close();
  }
});

test("retired seen id: a plain cold open shows What's new", { timeout: 60_000 }, async () => {
  const host = await seed(RETIRED);
  const context = await newContext(host.token, RETIRED);
  try {
    const page = await context.newPage();
    await openPlain(page);
    await whatsNewDialog(page).waitFor({ timeout: 15_000 });
  } finally {
    await context.close();
  }
});

test("far behind: the digest shows the 5 newest titles and a count of the rest, and Settings still lists every entry", { timeout: 90_000 }, async () => {
  const host = await seed(ENTRIES[10].id);
  const context = await newContext(host.token, ENTRIES[10].id);
  try {
    const page = await context.newPage();
    await openPlain(page);
    const dialog = whatsNewDialog(page);
    await dialog.waitFor({ timeout: 15_000 });
    assert.equal(await dialog.locator("article.whats-new-entry").count(), 0);
    const lines = dialog.locator(".whats-new-digest li");
    assert.equal(await lines.count(), 5);
    assert.equal(await lines.first().innerText(), ENTRIES[0].title);
    assert.equal(await dialog.locator(".whats-new-more").innerText(), "and 5 smaller fixes");
    await shot(page, "popup-capped");
    await gotIt(page);
    await dialog.waitFor({ state: "detached" });
    await page.getByRole("button", { name: "You", exact: true }).click();
    await page.getByRole("button", { name: /What's new/ }).click();
    await dialog.waitFor();
    assert.equal(await dialog.locator("article.whats-new-entry").count(), ENTRIES.length);
  } finally {
    await context.close();
  }
});
