import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { UA, testEmail, useHangry } from "./harness.js";

// Fake people only. Screenshots go to test/ui/screenshots (gitignored).
const SHOT_DIR = path.resolve("test/ui/screenshots/calm-whats-new");
const DAY = 86_400_000;

const hangry = useHangry({ tz: "UTC" });

type Entry = { id: string; title: string };
const ENTRIES = JSON.parse(fs.readFileSync(path.resolve("public/whats-new.json"), "utf8")) as Entry[];
const NEWEST = ENTRIES[0].id;

async function seed(seen: string) {
  const host = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Hana" });
  await hangry.call("POST", "/api/circles", host.token, { name: "Calm crew" });
  await hangry.call("POST", "/api/me/whats-new", host.token, { id: seen });
  return host;
}

/** A phone with a seen id (and optionally a shown timestamp) seeded once; the 3s poll is off. */
async function openPhone(token: string, seen: string, scheme: "dark" | "light" = "dark") {
  const context = await hangry.browser.newContext({ viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true, userAgent: UA, colorScheme: scheme });
  await context.addInitScript(({ value, seenId }) => {
    if (localStorage.getItem("fn_token")) return;
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_install_later", String(Date.now()));
    localStorage.setItem("fn_whats_new_seen", seenId);
  }, { value: token, seenId: seen });
  const page = await context.newPage();
  await page.goto(hangry.baseUrl);
  return page;
}

const dialogOf = (page: Page) => page.getByRole("dialog", { name: "What's new", exact: true });
const localSeen = (page: Page) => page.evaluate(() => localStorage.getItem("fn_whats_new_seen"));
const nowTab = (page: Page) => page.getByRole("button", { name: "Now", exact: true });

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

test("the digest shows one line per recent change, then waits 2 days even with new entries", { timeout: 120_000 }, async () => {
  const host = await seed(ENTRIES[7].id);
  const page = await openPhone(host.token, ENTRIES[7].id);
  try {
    const dialog = dialogOf(page);
    await dialog.waitFor({ timeout: 15_000 });
    await dialog.getByRole("heading", { name: "New in Spontaco", exact: true }).waitFor();
    assert.deepEqual(await dialog.locator(".whats-new-digest li").allInnerTexts(), ENTRIES.slice(0, 5).map((entry) => entry.title));
    assert.equal(await dialog.locator(".whats-new-more").innerText(), "and 2 smaller fixes");
    assert.equal(await dialog.locator(".whats-new-entry, .whats-new-date, ul ul").count(), 0);
    await shot(page, "digest-dark");
    await dialog.getByRole("button", { name: "Got it", exact: true }).click();
    await dialog.waitFor({ state: "detached" });
    assert.equal(await localSeen(page), NEWEST);
    assert.ok(Number(await page.evaluate(() => localStorage.getItem("fn_whats_new_shown_at"))) > Date.now() - DAY);

    // Newer entries appear (phone and account back at an older entry), but it is too soon: no dialog, still unseen.
    await hangry.call("POST", "/api/me/whats-new", host.token, { id: ENTRIES[3].id });
    await page.evaluate((id) => localStorage.setItem("fn_whats_new_seen", id), ENTRIES[3].id);
    await page.reload();
    await nowTab(page).waitFor();
    await page.waitForTimeout(3500);
    assert.equal(await dialog.count(), 0);
    assert.equal(await localSeen(page), ENTRIES[3].id);

    // 3 days after the last showing: it shows again with the waiting entries.
    await page.evaluate((stamp) => localStorage.setItem("fn_whats_new_shown_at", stamp), String(Date.now() - 3 * DAY));
    await page.reload();
    await dialog.waitFor({ timeout: 15_000 });
    assert.deepEqual(await dialog.locator(".whats-new-digest li").allInnerTexts(), ENTRIES.slice(0, 3).map((entry) => entry.title));
    assert.equal(await dialog.locator(".whats-new-more").count(), 0);
    await dialog.getByRole("button", { name: "Got it", exact: true }).click();
    assert.equal(await localSeen(page), NEWEST);
  } finally {
    await page.context().close();
  }
});

test("the manual What's new list keeps every entry, and the digest looks right in light", { timeout: 90_000 }, async () => {
  const host = await seed(ENTRIES[7].id);
  const page = await openPhone(host.token, ENTRIES[7].id, "light");
  try {
    const dialog = dialogOf(page);
    await dialog.waitFor({ timeout: 15_000 });
    await shot(page, "digest-light");
    await dialog.getByRole("button", { name: "Got it", exact: true }).click();
    await dialog.waitFor({ state: "detached" });

    await page.getByRole("button", { name: "You", exact: true }).click();
    await page.getByRole("button", { name: /What's new/ }).click();
    await dialog.waitFor();
    assert.equal(await dialog.locator(".whats-new-entry").count(), ENTRIES.length);
    await dialog.getByText("Recent changes to Spontaco.").waitFor();
    assert.ok((await dialog.locator(".whats-new-date").count()) === ENTRIES.length);
    await shot(page, "list-light");
  } finally {
    await page.context().close();
  }
});
