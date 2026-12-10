import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { cleanScan } from "../../src/chat/bill-scan.js";
import { flushChatNotices } from "../../src/chat/chat.js";
import { loadConfig } from "../../src/config.js";
import { api, testEmail, withApp } from "../http.js";
import { GOOD_RECEIPT, startFakeLlm, type FakeLlm, type FakeReply } from "../fake-llm.js";

// Fake people and a fake OpenAI-compatible gateway on 127.0.0.1. No real model is ever called.

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]);
const GIF = Buffer.from("GIF89a\x01\x00\x01\x00", "latin1");

async function withScan(reply: FakeReply | null, fn: (ctx: { port: number; llm: FakeLlm | null; token: string; path: string; foreign: string }) => Promise<void>, env: Record<string, string> = {}) {
  const llm = reply ? await startFakeLlm(reply) : null;
  try {
    await withApp(async ({ port }) => {
      try {
        const alex = await api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name: "Alex" }, status: 201 });
        await api(port, "POST", "/api/circles", { token: alex.token, body: { name: "Friends" }, status: 201 });
        const olli = await api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name: "Olli" }, status: 201 });
        await api(port, "POST", "/api/circles", { token: olli.token, body: { name: "Elsewhere" }, status: 201 });
        const social = (await api(port, "POST", "/api/socials", { token: alex.token, body: { note: "Dinner" }, status: 201 })).social;
        await fn({ port, llm, token: alex.token, path: `/api/socials/${social.id}/chat/bill-scan`, foreign: olli.token });
      } finally {
        await flushChatNotices(true);
      }
    }, { env: llm ? { BILL_LLM_BASE: llm.base, BILL_LLM_KEY: "test-key", ...env } : env });
  } finally {
    await llm?.close();
  }
}

const send = (port: number, path: string, token: string, data: Buffer) =>
  fetch(`http://127.0.0.1:${port}${path}`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/octet-stream" }, body: new Uint8Array(data) });

test("a good reply becomes a clamped bill and the gateway gets the key, model and a data URL", async () => {
  await withScan({ content: JSON.stringify(GOOD_RECEIPT) }, async ({ port, llm, token, path }) => {
    const response = await send(port, path, token, JPEG);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      items: [{ name: "Margherita", amountCents: 900 }, { name: "2x Beer", amountCents: 600 }],
      tipCents: 200,
      currency: "EUR",
      totalCents: 1700,
      mismatch: false,
    });
    const call = llm!.calls[0];
    assert.equal(call.path, "/v1/chat/completions");
    assert.equal(call.auth, "Bearer test-key");
    assert.equal(call.body.model, "claude-haiku-5-5");
    const parts = call.body.messages[0].content;
    assert.ok(parts[1].image_url.url.startsWith("data:image/jpeg;base64,"));
  });
});

test("fenced JSON works and a wrong total is flagged as a mismatch", async () => {
  const fenced = "Here you go:\n```json\n" + JSON.stringify({ ...GOOD_RECEIPT, totalCents: 1800 }) + "\n```";
  await withScan({ content: fenced }, async ({ port, token, path }) => {
    const body: any = await (await send(port, path, token, JPEG)).json();
    assert.equal(body.totalCents, 1800);
    assert.equal(body.mismatch, true);
  });
});

test("garbage, a gateway error and a timeout all answer 502 with the friendly line", async () => {
  const friendly = "Could not read that bill. Enter it by hand.";
  for (const [reply, env] of [
    [{ content: "I cannot read this" }, {}],
    [{ content: JSON.stringify({ items: [] }) }, {}],
    [{ status: 500, content: "boom" }, {}],
    [{ content: JSON.stringify(GOOD_RECEIPT), delayMs: 1600 }, { BILL_LLM_TIMEOUT: "1000" }],
  ] as const) {
    await withScan(reply, async ({ port, token, path }) => {
      const response = await send(port, path, token, JPEG);
      assert.equal(response.status, 502);
      assert.equal(((await response.json()) as any).error, friendly);
    }, env);
  }
});

test("unset BILL_LLM_* answers 503 and meta says scanning is off", async () => {
  await withScan(null, async ({ port, token, path }) => {
    assert.equal((await send(port, path, token, JPEG)).status, 503);
    const meta = await api(port, "GET", "/api/meta", { status: 200 });
    assert.equal(meta.billScan, false);
  });
  await withScan({ content: "{}" }, async ({ port }) => {
    assert.equal((await api(port, "GET", "/api/meta", { status: 200 })).billScan, true);
  });
  assert.equal(loadConfig({ BILL_LLM_BASE: "https://x.example/v1" }).billLlmBase, null);
});

test("a wrong image type is 415, an oversized one 413, and outsiders cannot scan", async () => {
  await withScan({ content: JSON.stringify(GOOD_RECEIPT) }, async ({ port, llm, token, path, foreign }) => {
    assert.equal((await send(port, path, token, GIF)).status, 415);
    assert.equal((await send(port, path, token, Buffer.concat([JPEG, Buffer.alloc(4 * 1024 * 1024)]))).status, 413);
    const outsider = await send(port, path, foreign, JPEG);
    assert.ok([403, 404].includes(outsider.status));
    assert.equal(llm!.calls.length, 0);
  });
});

test("the photo is never stored on disk", async () => {
  const dir = loadConfig({ DB_PATH: ":memory:" }).eventPhotosDir;
  const before = fs.existsSync(dir) ? fs.readdirSync(dir).length : 0;
  await withScan({ content: JSON.stringify(GOOD_RECEIPT) }, async ({ port, token, path, llm }) => {
    assert.equal((await send(port, path, token, JPEG)).status, 200);
    assert.equal(llm!.calls.length, 1);
  });
  assert.equal(fs.existsSync(dir) ? fs.readdirSync(dir).length : 0, before);
});

test("cleanScan clamps: drops bad rows, caps items, cleans names, falls back on currency and total", () => {
  const many = Array.from({ length: 80 }, (_, index) => ({ name: `Dish ${index}`, qty: 1, amountCents: 100 }));
  const capped = cleanScan(JSON.stringify({ items: many, currency: "EUR" }))!;
  assert.equal(capped.items.length, 60);

  const messy = cleanScan(JSON.stringify({
    items: [
      { name: "  Soup\n\tof   the day " + "x".repeat(200), qty: 150, amountCents: 449.6 },
      { name: "Free", qty: 1, amountCents: 0 },
      { name: "Huge", qty: 1, amountCents: 1_000_001 },
      { name: "Text", qty: 1, amountCents: "5" },
      { name: "Nan", qty: 1, amountCents: null },
      { qty: 3, amountCents: 300 },
    ],
    tipCents: 99_999_999,
    currency: "euro",
  }))!;
  assert.deepEqual(messy.items.map((item) => item.amountCents), [450, 300]);
  assert.ok(messy.items[0].name.length <= 80 && !/[\n\t]|\s\s/.test(messy.items[0].name));
  assert.equal(messy.items[1].name, "3x Item");
  assert.equal(messy.tipCents, 1_000_000);
  assert.equal(messy.currency, "EUR");
  assert.equal(messy.totalCents, 450 + 300 + 1_000_000);
  assert.equal(messy.mismatch, false);

  assert.equal(cleanScan("nope"), null);
  assert.equal(cleanScan("[]"), null);
  assert.equal(cleanScan(JSON.stringify({ items: "x" })), null);
  assert.equal(cleanScan(JSON.stringify({ items: [{ name: "a", amountCents: -4 }] })), null);
  assert.equal(cleanScan(JSON.stringify({ items: [{ name: "a", amountCents: 100 }], tipCents: -5, currency: "USD" }))!.currency, "USD");
});
