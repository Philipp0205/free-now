import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { skipWhatsNew } from "./whats-new-seen.js";
import { UA, dismissPaymentReminder, useHangry } from "./harness.js";
import { testEmail } from "../http.js";

// Fake people and a generated 1600x1200 picture only. Screenshots go to test/ui/screenshots (gitignored).
const SHOT_DIR = path.resolve("test/ui/screenshots/feed-photo-thumbs");
const hangry = useHangry({ tz: "UTC" });
const { call } = hangry;
const COUNT = 12;

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const byte of buf) {
    c ^= byte;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type), data]);
  const head = Buffer.alloc(4);
  head.writeUInt32BE(data.length);
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc32(body));
  return Buffer.concat([head, body, tail]);
}

/** A 1600x1200 banded picture. Flat bands deflate small, so it stays under the upload limit. */
function bigPng(): Buffer {
  const w = 1600;
  const h = 1200;
  const rows = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const at = y * (w * 3 + 1) + 1 + x * 3;
      rows[at] = 255 - Math.floor(x / 100) * 12;
      rows[at + 1] = 100 + Math.floor(y / 100) * 10;
      rows[at + 2] = 60 + Math.floor(x / 200) * 20;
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

const PNG = bigPng();

async function seed() {
  const host = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Hana" });
  const { circle } = await call("POST", "/api/circles", host.token, { name: "Thumbs" });
  for (let i = 0; i < COUNT; i++) {
    const date = new Date(Date.now() + (i + 1) * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const plan = (await call("POST", "/api/plans", host.token, { note: `Picnic ${i + 1}`, date, time: "12:00" })).plan;
    const up = await fetch(`${hangry.baseUrl}/api/plans/${plan.id}/photo`, { method: "PUT", headers: { authorization: `Bearer ${host.token}`, "content-type": "image/png" }, body: new Uint8Array(PNG) });
    assert.equal(up.status, 200);
  }
  hangry.confirmEmails();
  return { host, circle };
}

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

/** Counts the card photos that have decoded, and the ones still waiting. */
const photoState = (page: Page) => page.evaluate(() => {
  const imgs = [...document.querySelectorAll<HTMLImageElement>(".event-photo img")];
  const done = imgs.filter((img) => img.complete && img.naturalWidth > 0);
  return { total: imgs.length, loaded: done.length, widest: Math.max(0, ...done.map((img) => img.naturalWidth)), last: done.includes(imgs[imgs.length - 1]!) };
});

test("feed card photos are small and load only near the viewport, the lightbox shows full size", { timeout: 180_000 }, async () => {
  const { host, circle } = await seed();
  const context = await hangry.browser.newContext({ viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true, userAgent: UA, colorScheme: "dark" });
  await skipWhatsNew(context);
  await context.addInitScript(([value, id]) => {
    localStorage.setItem("fn_install_later", String(Date.now()));
    localStorage.setItem("fn_installed", "1");
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_circle", id);
    const live = new Set<string>();
    (window as unknown as { liveBlobs: Set<string> }).liveBlobs = live;
    const make = URL.createObjectURL.bind(URL);
    const drop = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = (obj: Blob | MediaSource) => { const url = make(obj); live.add(url); return url; };
    URL.revokeObjectURL = (url: string) => { live.delete(url); drop(url); };
  }, [host.token, circle.id]);
  await context.route(/arcgisonline|tile\.openstreetmap|basemaps\.cartocdn|protomaps|\.pmtiles/, (route) => route.fulfill({ status: 204, body: "" }));
  const page = await context.newPage();
  let requests = 0;
  page.on("request", (request) => { if (/\/api\/plans\/[^/]+\/photo/.test(request.url())) requests++; });
  try {
    await page.goto(hangry.baseUrl);
    await page.getByRole("heading", { name: "Now", exact: true, level: 1 }).waitFor();
    await dismissPaymentReminder(page);
    await page.locator(".event-photo img[src]").first().waitFor();
    await page.waitForTimeout(800);

    const first = await photoState(page);
    assert.equal(first.total, COUNT);
    assert.ok(first.loaded >= 1, "the first card photo loaded");
    assert.ok(first.widest <= 480, `card photos are small (${first.widest})`);
    assert.equal(first.last, false, "a card far below the viewport has not loaded");
    assert.ok(requests < COUNT, `fewer photo requests (${requests}) than events (${COUNT})`);
    await shot(page, "feed-top");

    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.locator(".event-photo").last().scrollIntoViewIfNeeded();
    await page.waitForFunction(() => {
      const imgs = [...document.querySelectorAll<HTMLImageElement>(".event-photo img")];
      const last = imgs[imgs.length - 1];
      return !!last && last.complete && last.naturalWidth > 0;
    });
    const bottom = await photoState(page);
    assert.ok(bottom.widest <= 480, `scrolled photos are small (${bottom.widest})`);
    assert.equal(bottom.last, true, "the last photo appears after scrolling");
    await shot(page, "feed-scrolled");

    const before = await page.evaluate(() => (window as unknown as { liveBlobs: Set<string> }).liveBlobs.size);
    await page.locator(".event-photo").last().click();
    const box = page.locator(".photo-lightbox");
    await box.waitFor();
    await page.waitForFunction(() => {
      const img = document.querySelector<HTMLImageElement>(".photo-lightbox img");
      return !!img && img.complete && img.naturalWidth > 480;
    });
    await shot(page, "lightbox");
    await page.getByRole("button", { name: "Close photo", exact: true }).click();
    await box.waitFor({ state: "detached" });
    const after = await page.evaluate(() => (window as unknown as { liveBlobs: Set<string> }).liveBlobs.size);
    assert.equal(after, before, "closing the lightbox leaves no extra blob URL");
  } finally {
    await context.close();
  }
});
