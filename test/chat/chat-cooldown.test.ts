import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { CHAT_BATCH_MS, CHAT_COOLDOWN_MS, flushChatNotices } from "../../src/chat/chat.js";
import { createApp } from "../../src/app.js";
import { loadConfig } from "../../src/config.js";
import { openDb } from "../../src/db.js";
import type { PushPayload, PushSender } from "../../src/app-kit/web-push.ts";
import { testEmail } from "../http.js";

const START = Date.parse("2026-06-01T15:00:00.000Z");

type Ctx = { port: number; db: DatabaseSync; sent: Array<{ endpoint: string; payload: PushPayload }>; at: (ms: number) => void };

async function withApp(fn: (ctx: Ctx) => Promise<void>) {
  const sent: Ctx["sent"] = [];
  process.env.PUSH_THROTTLE = "off";
  let now = START;
  const db = openDb(":memory:");
  const push: PushSender = { async send(sub, payload) { sent.push({ endpoint: sub.endpoint, payload }); } };
  const config = loadConfig({ PORT: "3000", APP_TZ: "UTC", DB_PATH: ":memory:" });
  const server = http.createServer(createApp({ db, push, config: { ...config, dbPath: ":memory:" }, now: () => now }));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const port = (server.address() as AddressInfo).port;
  try {
    await fn({ port, db, sent, at(ms) { now = ms; } });
  } finally {
    await flushChatNotices(true);
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
  }
}

async function api(port: number, method: string, pathname: string, options: { token?: string; body?: unknown; status?: number } = {}) {
  const response = await fetch(`http://127.0.0.1:${port}${pathname}`, {
    method,
    headers: {
      ...(options.body !== undefined ? { "content-type": "application/json" } : {}),
      ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await response.text();
  if (options.status !== undefined && response.status !== options.status) throw new Error(`${method} ${pathname} -> ${response.status} ${text}`);
  return text ? JSON.parse(text) : null;
}

async function seed(port: number) {
  const alex = await api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name: "Alex" }, status: 201 });
  const created = await api(port, "POST", "/api/circles", { token: alex.token, body: { name: "friends" }, status: 201 });
  const join = (name: string) => api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name, code: created.circle.inviteCode }, status: 201 });
  const ada = await join("Ada");
  const nia = await join("Nia");
  for (const person of [ada, nia]) {
    await api(port, "POST", "/api/push/subscribe", {
      token: person.token,
      body: { endpoint: `https://push.example/${person.user.id}`, keys: { p256dh: "p", auth: "a" } },
      status: 204,
    });
  }
  return { alex, ada, nia };
}

const say = (port: number, token: string, text: string, path = "/api/circles/chat") =>
  api(port, "POST", path, { token, body: { text }, status: 201 });
const to = (sent: Ctx["sent"], person: { user: { id: string } }) =>
  sent.filter((item) => item.endpoint.includes(person.user.id) && item.payload.tag.startsWith("chat:"));

test("a burst is one push with the count and the latest line, then one catch-up after the cooldown", async () => {
  await withApp(async ({ port, sent, at }) => {
    const { alex, ada, nia } = await seed(port);
    sent.length = 0;
    for (let n = 1; n <= 10; n += 1) await say(port, alex.token, `m${n}`);
    const first = START + CHAT_BATCH_MS;
    at(first);
    await flushChatNotices();
    assert.equal(to(sent, ada).length, 1);
    const burst = to(sent, ada)[0].payload;
    assert.equal(burst.body, "10 new messages");
    assert.equal(burst.count, 10);
    assert.equal(burst.preview, "Alex: m10");
    assert.equal(burst.add, false);
    assert.equal(to(sent, nia).length, 1, "Nia has her own push");

    at(first + 1000);
    for (let n = 11; n <= 13; n += 1) await say(port, alex.token, `m${n}`);
    at(first + CHAT_BATCH_MS + 1000);
    await flushChatNotices();
    assert.equal(to(sent, ada).length, 1, "nothing during the cooldown");

    at(first + CHAT_COOLDOWN_MS);
    await flushChatNotices();
    assert.equal(to(sent, ada).length, 2);
    const catchUp = to(sent, ada)[1].payload;
    assert.equal(catchUp.count, 3);
    assert.equal(catchUp.add, true);
    assert.equal(catchUp.preview, "Alex: m13");
    assert.equal(catchUp.body, "3 new messages");
  });
});

test("a mention breaks through the cooldown with the chat tag and no count", async () => {
  await withApp(async ({ port, sent, at }) => {
    const { alex, ada } = await seed(port);
    await say(port, alex.token, "hello");
    at(START + CHAT_BATCH_MS);
    await flushChatNotices();
    sent.length = 0;
    at(START + CHAT_BATCH_MS + 1000);
    const posted = await api(port, "POST", "/api/circles/chat", { token: alex.token, body: { text: "@ada now" }, status: 201 });
    const pushes = to(sent, ada);
    assert.equal(pushes.length, 1);
    assert.equal(pushes[0].payload.tag, `chat:${posted.chat.id}`);
    assert.equal(pushes[0].payload.body, "Alex mentioned you: @ada now");
    assert.equal(pushes[0].payload.count, undefined);
    assert.equal(pushes[0].payload.preview, undefined);
    assert.equal(pushes[0].payload.add, undefined);
  });
});

test("reading resets the cooldown: the next push is not delayed and does not add", async () => {
  await withApp(async ({ port, sent, at }) => {
    const { alex, ada, nia } = await seed(port);
    await say(port, alex.token, "one");
    const first = START + CHAT_BATCH_MS;
    at(first);
    await flushChatNotices();
    await api(port, "GET", "/api/circles/chat", { token: ada.token, status: 200 });
    sent.length = 0;
    at(first + 1000);
    await say(port, alex.token, "two");
    at(first + 1000 + CHAT_BATCH_MS);
    assert.ok(CHAT_BATCH_MS < CHAT_COOLDOWN_MS);
    await flushChatNotices();
    assert.equal(to(sent, ada).length, 1);
    assert.equal(to(sent, ada)[0].payload.add, false);
    assert.equal(to(sent, ada)[0].payload.count, 1);
    assert.equal(to(sent, nia).length, 0, "Nia has not read, so her cooldown still holds");
  });
});

test("another chat has its own cooldown", async () => {
  await withApp(async ({ port, sent, at }) => {
    const { alex, ada } = await seed(port);
    await say(port, alex.token, "circle line");
    const first = START + CHAT_BATCH_MS;
    at(first);
    await flushChatNotices();
    sent.length = 0;
    const social = await api(port, "POST", "/api/socials", { token: alex.token, body: { note: "Dinner" }, status: 201 });
    await api(port, "POST", `/api/socials/${social.social.id}/reply`, { token: ada.token, body: { reply: "in" }, status: 200 });
    sent.length = 0;
    at(first + 1000);
    await say(port, alex.token, "plan line", `/api/socials/${social.social.id}/chat`);
    at(first + 1000 + CHAT_BATCH_MS);
    await flushChatNotices();
    const pushes = to(sent, ada).filter((item) => item.payload.body === "Alex: plan line");
    assert.equal(pushes.length, 1);
    assert.equal(pushes[0].payload.add, false);
  });
});
