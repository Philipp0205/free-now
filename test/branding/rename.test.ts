import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import test from "node:test";
import zlib from "node:zlib";
import { FEED_NAME } from "../../src/calendar/calendar.js";
import { PRODID } from "../../src/calendar/ics.js";
import { api, testEmail, withApp } from "../http.js";

const PUBLIC = new URL("../../public/", import.meta.url);

/** Width and height from the IHDR chunk of a PNG file in public/. */
function pngSize(file: string): { width: number; height: number } {
  const bytes = fs.readFileSync(new URL(file, PUBLIC));
  assert.equal(bytes.subarray(1, 4).toString("latin1"), "PNG", `${file} is a PNG`);
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

test("the confirm email says Spontaco in subject and body", async () => {
  await withApp(async (ctx) => {
    await api(ctx, "POST", "/api/auth/start", { body: { name: "Fake Ada", email: testEmail() }, status: 201 });
    assert.equal(ctx.mail.length, 1);
    const [mail] = ctx.mail;
    assert.equal(mail.subject, "Confirm your email for Spontaco");
    assert.match(mail.text, /Confirm your email address for Spontaco/);
    assert.doesNotMatch(`${mail.subject} ${mail.text} ${mail.html}`, /Hangry/);
  });
});

test("the push test notification is titled Spontaco", async () => {
  await withApp(async (ctx) => {
    const { json } = await api(ctx, "POST", "/api/auth/start", { body: { name: "Fake Ada", email: testEmail() }, status: 201 });
    await api(ctx, "POST", "/api/push/subscribe", {
      token: json.token,
      body: { endpoint: "https://push.example/fake-endpoint", keys: { p256dh: "p256dh-key", auth: "auth-key" } },
      status: 204,
    });
    await api(ctx, "POST", "/api/push/test", { token: json.token, body: {}, status: 200 });
    assert.equal(ctx.sent.length, 1);
    assert.equal(ctx.sent[0].title, "Spontaco");
    assert.equal(ctx.sent[0].body, "Push works");
  });
});

test("the landing and privacy pages are named Spontaco", async () => {
  await withApp(async (ctx) => {
    for (const route of ["/welcome", "/privacy"]) {
      const html = await (await fetch(`http://127.0.0.1:${ctx.port}${route}`)).text();
      assert.match(html, /<title>[^<]*Spontaco[^<]*<\/title>/, route);
      assert.doesNotMatch(html, /\bHangry\b/, route);
    }
    const welcome = await (await fetch(`http://127.0.0.1:${ctx.port}/welcome`)).text();
    assert.match(welcome, /<meta name="apple-mobile-web-app-title" content="Spontaco"/);
  });
});

test("calendar feeds and files are named Spontaco", () => {
  assert.equal(FEED_NAME, "Spontaco");
  assert.equal(PRODID, "-//Spontaco//Calendar 1.0//EN");
});

test("every app icon exists at its declared size and the manifest points at real files", () => {
  const sizes: Record<string, number> = {
    "icons/icon-32.png": 32,
    "icons/icon-180.png": 180,
    "icons/icon-192.png": 192,
    "icons/icon-512.png": 512,
    "icons/icon-maskable-192.png": 192,
    "icons/icon-maskable-512.png": 512,
  };
  for (const [file, side] of Object.entries(sizes)) assert.deepEqual(pngSize(file), { width: side, height: side }, file);

  const manifest = JSON.parse(fs.readFileSync(new URL("manifest.webmanifest", PUBLIC), "utf8")) as {
    icons: Array<{ src: string; sizes: string }>;
  };
  assert.ok(manifest.icons.length >= 4);
  for (const icon of manifest.icons) {
    const file = icon.src.replace(/^\//, "");
    assert.ok(fs.existsSync(new URL(file, PUBLIC)), `${icon.src} exists`);
    const side = Number(icon.sizes.split("x")[0]);
    assert.deepEqual(pngSize(file), { width: side, height: side }, icon.src);
  }
});

const OLD_TWEMOJI_ICONS: Record<string, string> = {
  "icons/icon-32.png": "3d5a6f93c7138dfdca7fabcd4ab1a8a926bf03197a5d5129cd689acbceb0a8e3",
  "icons/icon-180.png": "ecf67e7b311962eb6d886b5f029b7f0a8414b530424a5e4ed3c075d7afacde59",
  "icons/icon-192.png": "0b289004cda980c5eb083734e3f2ae7d58b955070a594d7ed97c64df0edb3cc0",
  "icons/icon-512.png": "bb35b29182c913713dfbbf1df748c41659cae40d31e4caad647d65383074f521",
  "icons/icon-maskable-192.png": "07869ad3edbaf0be00e196cec6b4d6a57c847a6df71f9090338de8708edcdc8b",
  "icons/icon-maskable-512.png": "8295bb6d39ccc411cd3db78db17093fc11587c1013fa0d0cdd4cb1c7a12747d3",
};

/** First pixel of an 8-bit RGB PNG: every PNG filter leaves the first pixel of row 0 unchanged. */
function firstPixel(bytes: Buffer): number[] {
  const idat: Buffer[] = [];
  for (let at = 8; at < bytes.length; ) {
    const len = bytes.readUInt32BE(at);
    if (bytes.subarray(at + 4, at + 8).toString("latin1") === "IDAT") idat.push(bytes.subarray(at + 8, at + 8 + len));
    at += 12 + len;
  }
  const row = zlib.inflateSync(Buffer.concat(idat));
  return [row[1], row[2], row[3]];
}

test("app icons are the opaque Spontaco mascot on plum, not the old Twemoji taco", () => {
  for (const [file, oldHash] of Object.entries(OLD_TWEMOJI_ICONS)) {
    const bytes = fs.readFileSync(new URL(file, PUBLIC));
    assert.equal(bytes[24], 8, `${file} bit depth`);
    assert.equal(bytes[25], 2, `${file} is RGB with no alpha`);
    assert.deepEqual(firstPixel(bytes), [0x4a, 0x14, 0x5a], `${file} plum corner`);
    assert.notEqual(crypto.createHash("sha256").update(bytes).digest("hex"), oldHash, `${file} was regenerated`);
  }
});
