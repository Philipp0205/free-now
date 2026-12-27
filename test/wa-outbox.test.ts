import assert from "node:assert/strict";
import test from "node:test";
import { flushChatNotices } from "../src/chat/chat.js";
import { api, withApp, testEmail, type AppCtx, type SentPush } from "./http.js";

// Fake people only. The db is in memory and the bridge is just the test calling its routes.

const TOKEN = "b".repeat(40);
type Person = { token: string; user: { id: string; name: string } };
type Job = { id: string; linkId: string; messageId: string; waGroupId: string; text: string; createdAt: number };

function withChat(fn: (ctx: AppCtx<SentPush>) => Promise<void>) {
  return withApp(async (ctx) => {
    try {
      await fn(ctx);
    } finally {
      await flushChatNotices(true);
    }
  }, { sent: "envelope", env: { WA_BRIDGE_TOKEN: TOKEN, ADMIN_TOKEN: "a".repeat(32), GIPHY_API_KEY: "test-giphy-key" } });
}

async function setup(port: number, db: any) {
  const start = (name: string, code?: string): Promise<Person> => api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name, code }, status: 201 });
  const alex = await start("Alex");
  const created = await api(port, "POST", "/api/circles", { token: alex.token, body: { name: "friends" }, status: 201 });
  const ben = await start("Ben", created.circle.inviteCode);
  const cleo = await start("Cleo", created.circle.inviteCode);
  const social = (await api(port, "POST", "/api/socials", { token: alex.token, body: { note: "Dinner" }, status: 201 })).social;
  for (const guest of [ben, cleo]) await api(port, "POST", `/api/socials/${social.id}/reply`, { token: guest.token, body: { reply: "in" }, status: 200 });
  db.prepare("INSERT INTO wa_groups (wa_group_id, name, updated_at) VALUES ('g1', 'Dinner crew', 1)").run();
  const chat = `/api/socials/${social.id}/chat`;
  return { alex, ben, cleo, chat, social: social.id as string, link: `${chat}/wa-link`, circleId: created.circle.id as string };
}

async function linked(ctx: AppCtx<SentPush>) {
  const s = await setup(ctx.port, ctx.db);
  const made = await api(ctx.port, "POST", s.link, { token: s.alex.token, body: { waGroupId: "g1" }, status: 201 });
  return { ...s, linkId: made.waSync.link.id as string };
}

const bridge = (ctx: AppCtx<SentPush>, path: string, body: unknown, token = TOKEN) => api(ctx, "POST", `/api/wa/bridge/${path}`, { token, body });
const claim = async (ctx: AppCtx<SentPush>, limit?: number): Promise<Job[]> => (await bridge(ctx, "claim", limit ? { limit } : {})).json.jobs;
const say = (ctx: AppCtx<SentPush>, p: Person, chat: string, body: Record<string, unknown>) => api(ctx, "POST", chat, { token: p.token, body, status: 201 });
const consent = (ctx: AppCtx<SentPush>, p: Person, linkId: string, status: string) =>
  api(ctx, "POST", `/api/wa/links/${linkId}/consent`, { token: p.token, body: { status }, status: 200 });
const outbox = (db: any) => db.prepare("SELECT * FROM wa_outbox ORDER BY created_at, rowid").all() as any[];
const texts = (jobs: Job[]) => jobs.map((job) => job.text);

test("bridge routes are hidden without a valid token", async () => {
  await withApp(async (ctx) => {
    assert.equal((await bridge(ctx, "claim", {}, TOKEN)).status, 404, "token not configured");
  });
  await withApp(async (ctx) => {
    assert.equal((await bridge(ctx, "claim", {}, "short")).status, 404, "a short token is the same as none");
  }, { env: { WA_BRIDGE_TOKEN: "short" } });
  await withApp(async (ctx) => {
    assert.equal((await bridge(ctx, "claim", {}, "c".repeat(40))).status, 404, "wrong token");
    assert.equal((await bridge(ctx, "claim", {}, "")).status, 404, "no token");
    assert.equal((await bridge(ctx, "groups", { groups: [] }, "c".repeat(40))).status, 404);
    assert.equal((await bridge(ctx, "ack", { id: "x", ok: true }, "c".repeat(40))).status, 404);
    assert.equal((await bridge(ctx, "claim", {})).status, 200);
  }, { env: { WA_BRIDGE_TOKEN: TOKEN } });
});

test("groups sync replaces the stored groups", async () => {
  await withChat(async (ctx) => {
    const groups = () => ctx.db.prepare("SELECT wa_group_id, name FROM wa_groups ORDER BY wa_group_id").all();
    const first = await bridge(ctx, "groups", { groups: [{ id: "a", name: "Alpha" }, { id: "b", name: "Beta" }] });
    assert.deepEqual(first.json, { ok: true, count: 2 });
    assert.deepEqual(groups().map((g: any) => ({ ...g })), [{ wa_group_id: "a", name: "Alpha" }, { wa_group_id: "b", name: "Beta" }]);
    ctx.advance(5000);
    const second = await bridge(ctx, "groups", { groups: [{ id: "b", name: "Beta 2" }, { id: "c", name: "Gamma" }] });
    assert.deepEqual(second.json, { ok: true, count: 2 });
    assert.deepEqual(groups().map((g: any) => ({ ...g })), [{ wa_group_id: "b", name: "Beta 2" }, { wa_group_id: "c", name: "Gamma" }]);
    assert.equal((ctx.db.prepare("SELECT updated_at FROM wa_groups WHERE wa_group_id = 'b'").get() as any).updated_at, ctx.db.prepare("SELECT MAX(updated_at) AS t FROM wa_groups").get().t);
    assert.equal((await bridge(ctx, "groups", { groups: "nope" })).status, 400);
  });
});

test("an unlinked chat queues nothing", async () => {
  await withChat(async (ctx) => {
    const s = await setup(ctx.port, ctx.db);
    await say(ctx, s.alex, s.chat, { text: "hello" });
    assert.equal(outbox(ctx.db).length, 0);
  });
});

test("the proposer's text is queued and claimed as *Name:* text, then leased", async () => {
  await withChat(async (ctx) => {
    const s = await linked(ctx);
    ctx.advance(1000);
    await say(ctx, s.alex, s.chat, { text: "see you at 7" });
    const [row] = outbox(ctx.db);
    assert.equal(row.status, "pending");
    assert.equal(row.attempts, 0);
    assert.equal(row.next_attempt_at, row.created_at);
    const jobs = await claim(ctx);
    assert.equal(jobs.length, 1);
    assert.equal(jobs[0].text, "*Alex:* see you at 7");
    assert.equal(jobs[0].waGroupId, "g1");
    assert.equal(jobs[0].linkId, s.linkId);
    assert.equal(jobs[0].id, row.id);
    const leased = outbox(ctx.db)[0];
    assert.equal(leased.attempts, 1);
    assert.equal(leased.next_attempt_at, row.created_at + 60_000);
    assert.deepEqual(await claim(ctx), [], "a leased job is not handed out twice");
  });
});

test("claim honours the limit and sends oldest first", async () => {
  await withChat(async (ctx) => {
    const s = await linked(ctx);
    for (const word of ["one", "two", "three"]) {
      ctx.advance(10);
      await say(ctx, s.alex, s.chat, { text: word });
    }
    assert.deepEqual(texts(await claim(ctx, 2)), ["*Alex:* one", "*Alex:* two"]);
    assert.deepEqual(texts(await claim(ctx, 2)), ["*Alex:* three"]);
  });
});

test("a person is only synced from their approval on, never backfilled", async () => {
  await withChat(async (ctx) => {
    const s = await linked(ctx);
    ctx.advance(1000);
    await say(ctx, s.ben, s.chat, { text: "before approving" });
    assert.equal(outbox(ctx.db).length, 0);
    ctx.advance(1000);
    await consent(ctx, s.ben, s.linkId, "approved");
    assert.equal(outbox(ctx.db).length, 0, "approving does not queue earlier messages");
    ctx.advance(1000);
    await say(ctx, s.ben, s.chat, { text: "after approving" });
    assert.deepEqual(texts(await claim(ctx)), ["*Ben:* after approving"]);
  });
});

test("a declined person is never queued", async () => {
  await withChat(async (ctx) => {
    const s = await linked(ctx);
    ctx.advance(1000);
    await consent(ctx, s.cleo, s.linkId, "declined");
    ctx.advance(1000);
    await say(ctx, s.cleo, s.chat, { text: "no thanks" });
    assert.equal(outbox(ctx.db).length, 0);
  });
});

test("revoking skips an already queued message at claim time and queues nothing new", async () => {
  await withChat(async (ctx) => {
    const s = await linked(ctx);
    ctx.advance(1000);
    await consent(ctx, s.ben, s.linkId, "approved");
    ctx.advance(1000);
    await say(ctx, s.ben, s.chat, { text: "queued then revoked" });
    assert.equal(outbox(ctx.db).length, 1);
    ctx.advance(1000);
    await consent(ctx, s.ben, s.linkId, "revoked");
    assert.deepEqual(await claim(ctx), []);
    assert.deepEqual([outbox(ctx.db)[0].status, outbox(ctx.db)[0].error], ["skipped", "no_consent"]);
    ctx.advance(1000);
    await say(ctx, s.ben, s.chat, { text: "after revoking" });
    assert.equal(outbox(ctx.db).length, 1);
  });
});

test("a stopped link skips pending messages and queues nothing new", async () => {
  await withChat(async (ctx) => {
    const s = await linked(ctx);
    ctx.advance(1000);
    await say(ctx, s.alex, s.chat, { text: "pending" });
    await api(ctx, "POST", `/api/wa/links/${s.linkId}/stop`, { token: s.alex.token, body: {}, status: 200 });
    assert.deepEqual(await claim(ctx), []);
    assert.deepEqual([outbox(ctx.db)[0].status, outbox(ctx.db)[0].error], ["skipped", "link_stopped"]);
    await say(ctx, s.alex, s.chat, { text: "after stop" });
    assert.equal(outbox(ctx.db).length, 1);
  });
});

test("a message older than an hour is skipped as expired", async () => {
  await withChat(async (ctx) => {
    const s = await linked(ctx);
    ctx.advance(1000);
    await say(ctx, s.alex, s.chat, { text: "late" });
    ctx.advance(3_600_001);
    assert.deepEqual(await claim(ctx), []);
    assert.deepEqual([outbox(ctx.db)[0].status, outbox(ctx.db)[0].error], ["skipped", "expired"]);
  });
});

test("a GIF, a poll, a bill and join or decline lines are queued with their text", async () => {
  await withChat(async (ctx) => {
    const s = await linked(ctx);
    ctx.advance(1000);
    await consent(ctx, s.ben, s.linkId, "approved");
    ctx.advance(1000);
    const gif = { id: "abc123", title: "Happy dog", width: 200, height: 150, url: "https://media2.giphy.com/media/abc123/200w.gif" };
    await say(ctx, s.alex, s.chat, { gif });
    await say(ctx, s.alex, s.chat, { poll: { question: "Where?", options: ["Pizza", "Sushi"] } });
    await say(ctx, s.ben, s.chat, { bill: { mode: "even", items: [{ name: "Pizza", amountCents: 1000 }, { name: "Wine", amountCents: 2000 }], tipCents: 500, currency: "EUR" } });
    await api(ctx, "POST", `/api/socials/${s.social}/reply`, { token: s.ben.token, body: { reply: "can't" }, status: 200 });
    const line = (await api(ctx, "GET", s.chat, { token: s.ben.token })).json.chat.messages.filter((m: any) => m.system).at(-1).text as string;
    assert.match(line, /^Ben /);
    assert.deepEqual(texts(await claim(ctx)), [
      "*Alex:* sent a GIF",
      "*Alex:* Poll: Where? (Pizza, Sushi)",
      "*Ben:* Split bill: Pizza, Wine (€35.00)",
      `*Ben:* ${line}`,
    ]);
  });
});

test("an approved person's join line is queued, other system lines are not", async () => {
  await withChat(async (ctx) => {
    const s = await linked(ctx);
    ctx.advance(1000);
    await consent(ctx, s.cleo, s.linkId, "approved");
    ctx.advance(1000);
    await api(ctx, "POST", `/api/socials/${s.social}/reply`, { token: s.cleo.token, body: { reply: "can't" }, status: 200 });
    await api(ctx, "POST", `/api/socials/${s.social}/reply`, { token: s.cleo.token, body: { reply: "maybe" }, status: 200 });
    await api(ctx, "POST", `/api/socials/${s.social}/reply`, { token: s.cleo.token, body: { reply: "in" }, status: 200 });
    const [declined, joined] = texts(await claim(ctx));
    assert.match(declined, /^\*Cleo:\* Cleo /);
    assert.match(joined, /^\*Cleo:\* Cleo /);
    assert.equal(outbox(ctx.db).length, 2, "maybe is not sent");
  });
});

test("photos, reactions, bot lines and edits are not queued", async () => {
  await withChat(async (ctx) => {
    const s = await linked(ctx);
    ctx.advance(1000);
    const posted = await say(ctx, s.alex, s.chat, { text: "original" });
    const id = posted.json.chat.messages.at(-1).id as string;
    assert.equal(outbox(ctx.db).length, 1);
    const photo = await fetch(`http://127.0.0.1:${ctx.port}${s.chat}/photo`, {
      method: "POST",
      headers: { authorization: `Bearer ${s.alex.token}`, "x-circle": s.circleId, "content-type": "application/octet-stream" },
      body: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]),
    });
    assert.equal(photo.status, 201);
    await api(ctx, "POST", `/api/messages/${id}/reactions`, { token: s.ben.token, body: { emoji: "👍" }, status: 200 });
    await api(ctx, "PATCH", `/api/messages/${id}`, { token: s.alex.token, body: { text: "edited" }, status: 200 });
    assert.equal(outbox(ctx.db).length, 1, "only the original text is queued");
    const kinds = (ctx.db.prepare("SELECT kind FROM messages WHERE kind IN ('goblin', 'sponti')").all() as any[]).length;
    await say(ctx, s.alex, s.chat, { text: "@Goblin the map is slow" });
    await say(ctx, s.alex, s.chat, { text: "@Sponti remember pizza" });
    const bots = (ctx.db.prepare("SELECT id FROM messages WHERE kind IN ('goblin', 'sponti')").all() as any[]).map((row) => row.id);
    assert.equal(bots.length - kinds, 2, "both bot replies were written");
    const queued = outbox(ctx.db).map((row) => row.message_id);
    assert.equal(queued.length, 3, "the original and the two lines Alex typed");
    for (const bot of bots) assert.ok(!queued.includes(bot));
  });
});

test("ack sent stores the WhatsApp id, ack error retries with backoff then fails", async () => {
  await withChat(async (ctx) => {
    const s = await linked(ctx);
    ctx.advance(1000);
    await say(ctx, s.alex, s.chat, { text: "one" });
    await say(ctx, s.alex, s.chat, { text: "two" });
    const [first, second] = await claim(ctx);
    assert.equal((await bridge(ctx, "ack", { id: first.id, ok: true, waMessageId: "wa-1" })).status, 200);
    const sent = outbox(ctx.db).find((row) => row.id === first.id);
    assert.deepEqual([sent.status, sent.wa_message_id, sent.error], ["sent", "wa-1", null]);
    assert.equal((await bridge(ctx, "ack", { id: "nope", ok: true })).status, 404);

    for (let attempt = 1; attempt <= 5; attempt++) {
      const row = () => outbox(ctx.db).find((r) => r.id === second.id);
      assert.equal(row().attempts, attempt);
      const before = ctx.db.prepare("SELECT updated_at FROM wa_outbox WHERE id = ?").get(second.id) as any;
      const failed = await bridge(ctx, "ack", { id: second.id, ok: false, error: "offline" });
      assert.deepEqual(failed.json, { ok: true });
      if (attempt < 5) {
        assert.equal(row().status, "pending");
        assert.equal(row().error, "offline");
        assert.equal(row().next_attempt_at, row().updated_at + 15_000 * 2 ** (attempt - 1));
        assert.ok(before.updated_at <= row().updated_at);
        ctx.advance(15_000 * 2 ** (attempt - 1));
        assert.equal((await claim(ctx)).length, 1, "due again after the backoff");
      } else {
        assert.deepEqual([row().status, row().error], ["failed", "offline"]);
      }
    }
    assert.deepEqual(await claim(ctx), []);
  });
});
