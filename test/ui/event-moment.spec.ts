import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { skipWhatsNew } from "./whats-new-seen.js";
import { UA, dismissPaymentReminder, useHangry } from "./harness.js";
import { testEmail } from "../http.js";

// Fake people and a generated picture only. Screenshots go to test/ui/screenshots (gitignored).
const SHOT_DIR = path.resolve("test/ui/screenshots/event-moment");
// Tue 10 Nov 2026, 11:00 UTC. Server and browser share this clock.
const NOW = Date.parse("2026-11-10T11:00:00Z");
const DAY = "2026-11-10";
const MINUTE = 60_000;
const hangry = useHangry({ tz: "UTC", now: () => NOW });

const CRC = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type), data]);
  let crc = 0xffffffff;
  for (const byte of body) crc = CRC[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  const head = Buffer.alloc(4);
  head.writeUInt32BE(data.length);
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
  return Buffer.concat([head, body, tail]);
}

/** A 320x180 orange to teal gradient PNG, built in memory. */
function gradientPng(): Buffer {
  const w = 320;
  const h = 180;
  const rows = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    const at = y * (w * 3 + 1);
    for (let x = 0; x < w; x++) {
      rows[at + 1 + x * 3] = Math.round(255 - (x / w) * 200);
      rows[at + 2 + x * 3] = Math.round(120 + (y / h) * 100);
      rows[at + 3 + x * 3] = Math.round(60 + (x / w) * 180);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(rows)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const FILE = { name: "group.png", mimeType: "image/png", buffer: gradientPng() };

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`), animations: "disabled" });
}

/** Alex hosts and Bea is in the circle. */
async function seed() {
  const alex = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Alex" });
  const circle = (await hangry.call("POST", "/api/circles", alex.token, { name: "Friends" })).circle;
  const bea = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Bea", code: circle.inviteCode });
  hangry.confirmEmails();
  return { alex, bea, circle };
}

/** A plan that has been on since 10:00 (the API wants a start still ahead, so it is moved back with SQL). */
async function ongoingPlan(circleId: string, host: { token: string }, guest: { token: string }, note: string): Promise<string> {
  const plan = (await hangry.call("POST", `/api/plans?circle=${circleId}`, host.token, { note, place: "Hall", date: DAY, time: "15:00" })).plan;
  await hangry.call("POST", `/api/plans/${plan.id}/join`, guest.token, {});
  hangry.db.prepare("UPDATE plans SET at_time = '10:00' WHERE id = ?").run(plan.id);
  return plan.id;
}

async function phone(token: string, circleId: string, scheme: "light" | "dark"): Promise<Page> {
  const context = await hangry.browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, userAgent: UA, colorScheme: scheme });
  await skipWhatsNew(context);
  await context.addInitScript(([value, circle]) => {
    localStorage.setItem("fn_install_later", String(Date.now()));
    localStorage.setItem("fn_installed", "1");
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_circle", circle);
  }, [token, circleId]);
  await context.route(/arcgisonline|tile\.openstreetmap|basemaps\.cartocdn|protomaps|\.pmtiles/, (route) => route.fulfill({ status: 204, body: "" }));
  const page = await context.newPage();
  await page.clock.setFixedTime(NOW);
  await page.goto(hangry.baseUrl);
  await page.getByRole("heading", { name: "Now", exact: true, level: 1 }).waitFor();
  await dismissPaymentReminder(page);
  return page;
}

async function loaded(page: Page, selector: string): Promise<void> {
  await page.waitForFunction((sel) => {
    const img = document.querySelector<HTMLImageElement>(`${sel} img`);
    return !!img && img.complete && img.naturalWidth > 0;
  }, selector);
}

test("an open Taco moment: chip, banner, one photo for the whole group, seen by the other attendee", { timeout: 180_000 }, async () => {
  const { alex, bea, circle } = await seed();
  const planId = await ongoingPlan(circle.id, alex, bea, "Supper");
  hangry.db.prepare("INSERT INTO plan_moments (plan_id, moment_at) VALUES (?, ?)").run(planId, NOW - MINUTE);

  const mine = await phone(alex.token, circle.id, "dark");
  const errors: string[] = [];
  mine.on("pageerror", (error) => errors.push(error.message));
  try {
    const card = mine.locator(`article[data-plan="${planId}"]`);
    await card.locator(".moment-chip").waitFor();
    assert.equal((await card.locator(".moment-chip").textContent())?.trim(), "📸 Taco moment");
    await shot(mine, "home-chip-dark");

    await card.locator(".card-body").click();
    const sheet = mine.locator(".sheet[aria-label='Details']");
    const banner = sheet.locator(".moment-banner");
    await banner.waitFor();
    assert.match((await banner.textContent()) || "", /🌮 Taco moment! Snap the group now/);
    const snap = banner.locator("#moment-snap");
    assert.equal((await snap.textContent())?.trim(), "Snap photo");
    assert.ok(((await snap.boundingBox())?.height ?? 0) >= 44, "a 44px tap target");
    await shot(mine, "banner-dark");

    await snap.click();
    const input = mine.locator("input#moment-file");
    assert.equal(await input.getAttribute("capture"), "environment");
    await input.setInputFiles(FILE);
    await banner.waitFor({ state: "detached", timeout: 15_000 });
    await loaded(mine, ".moment-big");
    await sheet.locator(".moment-photos .members-title", { hasText: "Taco moment" }).waitFor();
    await sheet.locator("#moment-another").waitFor();
    await shot(mine, "done-dark");

    await mine.locator("#moment-another").click();
    await input.setInputFiles(FILE);
    await mine.locator(".moment-thumb").waitFor({ timeout: 15_000 });
    await loaded(mine, ".moment-thumb");
    await shot(mine, "done-extra-dark");
  } finally {
    await mine.context().close();
  }
  assert.deepEqual(errors, []);

  const theirs = await phone(bea.token, circle.id, "light");
  try {
    const card = theirs.locator(`article[data-plan="${planId}"]`);
    await card.waitFor();
    assert.equal(await card.locator(".moment-chip").count(), 0, "done: no chip");
    await card.locator(".card-body").click();
    const sheet = theirs.locator(".sheet[aria-label='Details']");
    await sheet.locator(".moment-big").waitFor();
    assert.equal(await sheet.locator(".moment-banner").count(), 0);
    await loaded(theirs, ".moment-big");
    const ids = await sheet.locator("[data-moment-photo]").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-moment-photo")));
    assert.equal(ids.length, 2);
    const rows = hangry.db.prepare("SELECT id FROM plan_moment_photos WHERE plan_id = ? ORDER BY created_at, rowid").all(planId) as Array<{ id: string }>;
    assert.deepEqual(ids, rows.map((row) => row.id));
    await shot(theirs, "done-light");
  } finally {
    await theirs.context().close();
  }
});

test("a banner in light, and the missed marker after a plan ended with no photo", { timeout: 180_000 }, async () => {
  const { alex, bea, circle } = await seed();
  const open = await ongoingPlan(circle.id, alex, bea, "Games");
  hangry.db.prepare("INSERT INTO plan_moments (plan_id, moment_at) VALUES (?, ?)").run(open, NOW - MINUTE);
  const over = await ongoingPlan(circle.id, alex, bea, "Brunch");
  hangry.db.prepare("UPDATE plans SET at_time = '08:00', ended_at = ? WHERE id = ?").run(NOW - 60 * MINUTE, over);
  hangry.db.prepare("INSERT INTO plan_moments (plan_id, moment_at, notified_at) VALUES (?, ?, ?)").run(over, NOW - 120 * MINUTE, NOW - 120 * MINUTE);

  const page = await phone(bea.token, circle.id, "light");
  try {
    await page.locator(`article[data-plan="${open}"] .card-body`).click();
    const sheet = page.locator(".sheet[aria-label='Details']");
    await sheet.locator(".moment-banner").waitFor();
    await shot(page, "banner-light");
    await sheet.locator(".sheet-close").click(); // full-screen details cover the scrim
    await sheet.waitFor({ state: "detached" });

    await page.locator(".tabbar").getByRole("button", { name: "Events", exact: true }).click();
    await page.locator(".cal-grid").waitFor({ timeout: 10_000 });
    await page.locator(`.cal-cell[data-day="${DAY}"]`).click();
    await page.locator(".cal-day .cal-event.ended", { hasText: "Brunch" }).click();
    const marker = sheet.locator(".moment-missed");
    await marker.waitFor();
    assert.equal((await marker.textContent())?.trim(), "Taco moment missed");
    assert.equal(await sheet.locator(".moment-banner").count(), 0);
    await shot(page, "missed-light");
  } finally {
    await page.context().close();
  }
});

test("a circle member who is not In sees the photo and the missed marker, never the banner or Add another", { timeout: 180_000 }, async () => {
  const { alex, bea, circle } = await seed();
  const cam = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Cam", code: circle.inviteCode });
  hangry.confirmEmails();
  const open = await ongoingPlan(circle.id, alex, bea, "Games");
  hangry.db.prepare("INSERT INTO plan_moments (plan_id, moment_at) VALUES (?, ?)").run(open, NOW - MINUTE);
  const over = await ongoingPlan(circle.id, alex, bea, "Brunch");
  hangry.db.prepare("UPDATE plans SET at_time = '08:00', ended_at = ? WHERE id = ?").run(NOW - 60 * MINUTE, over);
  hangry.db.prepare("INSERT INTO plan_moments (plan_id, moment_at, notified_at) VALUES (?, ?, ?)").run(over, NOW - 120 * MINUTE, NOW - 120 * MINUTE);

  for (const scheme of ["dark", "light"] as const) {
    const page = await phone(cam.token, circle.id, scheme);
    try {
      const card = page.locator(`article[data-plan="${open}"]`);
      await card.waitFor();
      assert.equal(await page.locator(".moment-chip").count(), 0, "no chip while the moment is open");
      await card.locator(".card-body").click();
      const sheet = page.locator(".sheet[aria-label='Details']");
      await sheet.waitFor();
      await page.waitForTimeout(300);
      assert.equal(await sheet.locator(".moment-banner").count(), 0, "no banner");
      if (scheme === "dark") {
        const posted = await fetch(`${hangry.baseUrl}/api/plans/${open}/moment/photos`, {
          method: "POST",
          headers: { authorization: `Bearer ${bea.token}`, "content-type": "image/png" },
          body: new Uint8Array(FILE.buffer),
        });
        assert.equal(posted.status, 201);
      }
      await sheet.locator(".sheet-close").click();
      await sheet.waitFor({ state: "detached" });
      await page.reload();
      await page.getByRole("heading", { name: "Now", exact: true, level: 1 }).waitFor();
      await dismissPaymentReminder(page);
      await page.locator(`article[data-plan="${open}"] .card-body`).click();
      await sheet.locator(".moment-big").waitFor();
      await loaded(page, ".moment-big");
      assert.equal(await sheet.locator("#moment-another").count(), 0, "no Add another");
      assert.equal(await sheet.locator(".moment-banner").count(), 0);
      await shot(page, `non-attendee-done-${scheme}`);
      await sheet.locator(".sheet-close").click();
      await sheet.waitFor({ state: "detached" });

      await page.locator(".tabbar").getByRole("button", { name: "Events", exact: true }).click();
      await page.locator(".cal-grid").waitFor({ timeout: 10_000 });
      await page.locator(`.cal-cell[data-day="${DAY}"]`).click();
      await page.locator(".cal-day .cal-event.ended", { hasText: "Brunch" }).click();
      const marker = sheet.locator(".moment-missed");
      await marker.waitFor();
      assert.equal((await marker.textContent())?.trim(), "Taco moment missed");
      await shot(page, `non-attendee-missed-${scheme}`);
    } finally {
      await page.context().close();
    }
  }
});
