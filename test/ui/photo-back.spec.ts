import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { skipWhatsNew } from "./whats-new-seen.js";
import { SIZES, UA, dismissPaymentReminder, useHangry } from "./harness.js";
import { testEmail } from "../http.js";

// Fake people and a tiny generated picture only. Screenshots go to test/ui/screenshots (gitignored).
const SHOT_DIR = path.resolve("test/ui/screenshots/photo-back");
const hangry = useHangry({ tz: "UTC" });
const { call } = hangry;

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}-w${page.viewportSize()!.width}.png`) });
}

/** A 96x64 orange to teal gradient PNG, built in memory. */
function tinyPng(): Buffer {
  const crc = (buf: Buffer) => {
    let c = 0xffffffff;
    for (const byte of buf) {
      c ^= byte;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const head = Buffer.alloc(4);
    head.writeUInt32BE(data.length);
    const tail = Buffer.alloc(4);
    tail.writeUInt32BE(crc(body));
    return Buffer.concat([head, body, tail]);
  };
  const w = 96;
  const h = 64;
  const rows = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const at = y * (w * 3 + 1) + 1 + x * 3;
      rows[at] = 255 - x * 2;
      rows[at + 1] = 120 + y;
      rows[at + 2] = 60 + x;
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

const PNG = tinyPng();

/** Hana hosts a circle with one plan carrying a cover photo and one circle chat photo. */
async function seed(label: string) {
  const host = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Hana" });
  const { circle } = await call("POST", "/api/circles", host.token, { name: `Back ${label}` });
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const plan = (await call("POST", "/api/plans", host.token, { note: "Lantern night", date: tomorrow, time: "19:00" })).plan;
  const up = await fetch(`${hangry.baseUrl}/api/plans/${plan.id}/photo`, { method: "PUT", headers: { authorization: `Bearer ${host.token}`, "content-type": "image/png" }, body: new Uint8Array(PNG) });
  assert.equal(up.status, 200);
  const chat = await fetch(`${hangry.baseUrl}/api/circles/chat/photo`, {
    method: "POST",
    headers: { authorization: `Bearer ${host.token}`, "x-circle": circle.id, "content-type": "application/octet-stream" },
    body: new Uint8Array(PNG),
  });
  assert.equal(chat.status, 201);
  hangry.confirmEmails();
  return { host, circle };
}

async function phone(width: number, height: number, token: string, circleId: string): Promise<Page> {
  const context = await hangry.browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, userAgent: UA, colorScheme: "dark" });
  await skipWhatsNew(context);
  await context.addInitScript(([value, circle]) => {
    localStorage.setItem("fn_install_later", String(Date.now()));
    localStorage.setItem("fn_installed", "1");
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_circle", circle);
  }, [token, circleId]);
  await context.route(/arcgisonline|tile\.openstreetmap|basemaps\.cartocdn|protomaps|\.pmtiles/, (route) => route.fulfill({ status: 204, body: "" }));
  const page = await context.newPage();
  await page.goto(hangry.baseUrl);
  await page.getByRole("heading", { name: "Now", exact: true, level: 1 }).waitFor();
  await dismissPaymentReminder(page);
  const card = page.locator(".card-plan", { hasText: "Lantern night" });
  await card.locator(".event-photo img").waitFor();
  return page;
}

const LIGHTBOX = (page: Page) => page.getByRole("dialog", { name: "Photo from Hana", exact: true });
const overlay = (page: Page) => page.evaluate(() => (history.state?.hangryOverlay as number | undefined) ?? 0);
const back = (page: Page) => page.evaluate(() => history.back());

async function openCardPhoto(page: Page): Promise<void> {
  await page.locator(".card-plan", { hasText: "Lantern night" }).getByRole("button", { name: "View photo", exact: true }).click();
  await LIGHTBOX(page).waitFor();
}

async function stillOnNow(page: Page): Promise<void> {
  await page.locator(".tabbar").waitFor();
  assert.equal(await page.locator(".chat-screen").count(), 0, "no chat screen");
  await page.locator(".card-plan", { hasText: "Lantern night" }).waitFor();
}

for (const [width, height] of SIZES) {
  test(`Back closes a plan photo and stays on Now at ${width}`, { timeout: 120_000 }, async () => {
    const { host, circle } = await seed(`a${width}`);
    const page = await phone(width, height, host.token, circle.id);
    try {
      const url = page.url();
      await openCardPhoto(page);
      assert.equal(await overlay(page), 1, "one history entry for the photo");
      await shot(page, "open");
      await back(page);
      await LIGHTBOX(page).waitFor({ state: "detached" });
      assert.equal(page.url(), url);
      await stillOnNow(page);
      await shot(page, "after-back");
    } finally {
      await page.context().close();
    }
  });
}

test("Close photo leaves no extra Back step, and reopening still closes with Back", { timeout: 120_000 }, async () => {
  const { host, circle } = await seed("close");
  const page = await phone(360, 640, host.token, circle.id);
  try {
    const url = page.url();
    await openCardPhoto(page);
    await page.getByRole("button", { name: "Close photo", exact: true }).click();
    await LIGHTBOX(page).waitFor({ state: "detached" });
    await page.waitForFunction(() => !history.state?.hangryOverlay);
    await stillOnNow(page);

    // Open, close, reopen: still one entry, and Back closes the photo only.
    await openCardPhoto(page);
    assert.equal(await overlay(page), 1);
    await back(page);
    await LIGHTBOX(page).waitFor({ state: "detached" });
    assert.equal(page.url(), url);
    await stillOnNow(page);

    // Nothing is left over, so the next Back is the browser's own and leaves the app.
    await page.goBack({ timeout: 15_000 }); // leaves the app for the blank page before it
    assert.equal(page.url(), "about:blank");
    assert.equal(await LIGHTBOX(page).count(), 0, "Back does not reopen the photo");
  } finally {
    await page.context().close();
  }
});

test("Back closes a chat photo and stays in the chat, then a second Back leaves it", { timeout: 120_000 }, async () => {
  const { host, circle } = await seed("chat");
  const page = await phone(360, 640, host.token, circle.id);
  try {
    await page.locator(".tabbar").getByRole("button", { name: /^Chat/ }).click();
    await page.locator(".chat-screen").waitFor();
    const bubble = page.locator(".chat-log .chat-photo");
    await bubble.waitFor();
    await page.waitForFunction(() => {
      const img = document.querySelector<HTMLImageElement>(".chat-log .chat-photo img");
      return !!img && img.complete && img.naturalWidth > 0;
    });
    const url = page.url();
    await bubble.tap();
    await page.locator(".photo-lightbox").waitFor();
    await shot(page, "chat-open");
    await back(page);
    await page.locator(".photo-lightbox").waitFor({ state: "detached" });
    assert.equal(page.url(), url);
    await page.locator(".chat-screen").waitFor();
    await shot(page, "chat-after-back");
    await back(page);
    await page.locator(".chat-screen").waitFor({ state: "detached" });
    await page.locator(".tabbar").waitFor();
  } finally {
    await page.context().close();
  }
});

test("Back closes a photo opened from the People joining sheet and leaves the sheet open", { timeout: 120_000 }, async () => {
  const { host, circle } = await seed("details");
  const page = await phone(360, 640, host.token, circle.id);
  try {
    await page.locator(".card-plan", { hasText: "Lantern night" }).locator(".chat-row").click();
    await page.locator(".chat-screen").waitFor();
    await page.getByRole("button", { name: "Event details" }).click();
    const sheet = page.getByRole("dialog", { name: "People joining", exact: true });
    await sheet.locator(".detail-photo img").waitFor();
    await sheet.locator(".detail-photo").click();
    await LIGHTBOX(page).waitFor();
    await back(page);
    await LIGHTBOX(page).waitFor({ state: "detached" });
    await sheet.waitFor();
    await shot(page, "details-after-back");
    await back(page);
    await sheet.waitFor({ state: "detached" });
  } finally {
    await page.context().close();
  }
});
