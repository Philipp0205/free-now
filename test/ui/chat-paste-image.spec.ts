import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { skipWhatsNew } from "./whats-new-seen.js";
import { UA, useHangry } from "./harness.js";
import { testEmail } from "../http.js";

// Fake people and a generated picture only. Screenshots go to test/ui/screenshots (gitignored).
const SHOT_DIR = path.resolve("test/ui/screenshots/paste-image");
const hangry = useHangry({ tz: "UTC" });
const { call } = hangry;

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}-w${page.viewportSize()!.width}.png`) });
}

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

const PNG_BASE64 = gradientPng().toString("base64");

/** Alice and Bea share a circle. */
async function seed(label: string) {
  const alice = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Alice" });
  const { circle } = await call("POST", "/api/circles", alice.token, { name: `Paste ${label}` });
  const bea = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Bea", code: circle.inviteCode });
  hangry.confirmEmails();
  return { alice, bea, circle };
}

async function phone(token: string, circleId: string): Promise<Page> {
  const context = await hangry.browser.newContext({ viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true, userAgent: UA, colorScheme: "dark" });
  await skipWhatsNew(context);
  await context.addInitScript(([value, circle]) => {
    localStorage.setItem("fn_install_later", String(Date.now()));
    localStorage.setItem("fn_installed", "1");
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_circle", circle);
  }, [token, circleId]);
  const page = await context.newPage();
  await page.goto(hangry.baseUrl);
  await page.locator(".tabbar").waitFor();
  return page;
}

/** Fires a real paste event on the composer. Returns whether the page cancelled it. */
async function paste(page: Page, kind: "image" | "text"): Promise<boolean> {
  return page.evaluate(([mode, base64]) => {
    const data = new DataTransfer();
    if (mode === "image") {
      const bytes = Uint8Array.from(atob(base64!), (c) => c.charCodeAt(0));
      data.items.add(new File([bytes], "shot.png", { type: "image/png" }));
    } else {
      data.setData("text/plain", "just words");
    }
    const event = new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true });
    document.getElementById("chat-input")!.dispatchEvent(event);
    return event.defaultPrevented;
  }, [kind, PNG_BASE64] as const);
}

async function openCircleChat(page: Page) {
  await page.locator(".tabbar").getByRole("button", { name: /^Chat/ }).click();
  await page.locator(".chat-compose").waitFor();
}

test("a pasted image is staged like a picked photo and sent", { timeout: 120_000 }, async () => {
  const { alice, circle } = await seed("image");
  const page = await phone(alice.token, circle.id);
  try {
    await openCircleChat(page);
    assert.equal(await paste(page, "image"), true, "the image paste is taken over");
    const preview = page.locator(".chat-compose .photo-preview");
    await preview.locator("img").waitFor();
    assert.equal(await page.locator(".chat-log .chat-photo").count(), 0, "pasting sends nothing yet");
    assert.equal(await page.locator("#chat-input").inputValue(), "", "nothing lands in the box");
    await shot(page, "staged");
    await page.locator(".chat-compose .chat-send").tap();
    await page.locator(".chat-log .chat-photo").waitFor();
    assert.equal(await preview.count(), 0, "the preview goes once it is sent");
    await shot(page, "sent");
  } finally {
    await page.context().close();
  }
});

test("pasting text still works and stages nothing", { timeout: 120_000 }, async () => {
  const { alice, circle } = await seed("text");
  const page = await phone(alice.token, circle.id);
  try {
    await openCircleChat(page);
    assert.equal(await paste(page, "text"), false, "a text paste is left to the browser");
    await page.locator("#chat-input").focus();
    await page.keyboard.insertText("just words");
    assert.equal(await page.locator("#chat-input").inputValue(), "just words");
    assert.equal(await page.locator(".chat-compose .photo-preview").count(), 0);
    await shot(page, "text");
  } finally {
    await page.context().close();
  }
});

test("pasting an image in a dm stages nothing", { timeout: 120_000 }, async () => {
  const { alice, bea, circle } = await seed("dm");
  await call("POST", `/api/dms/${bea.user.id}/chat`, alice.token, { text: "hello Bea" });
  const page = await phone(alice.token, circle.id);
  try {
    await openCircleChat(page);
    await page.getByRole("button", { name: "Messages", exact: true }).click();
    await page.locator(".dm-row", { hasText: "Bea" }).click();
    await page.locator(".chat-head h1", { hasText: "Bea" }).waitFor();
    assert.equal(await paste(page, "image"), false, "the paste is not taken over");
    await page.waitForTimeout(500);
    assert.equal(await page.locator(".chat-compose .photo-preview").count(), 0);
    await shot(page, "dm");
  } finally {
    await page.context().close();
  }
});
