import assert from "node:assert/strict";
import test from "node:test";
import { flushChatNotices } from "../src/chat/chat.js";
import { api, withApp, type AppCtx, type SentPush, testEmail } from "./http.js";

// Fake people only. Push goes to a recorder, the db is in memory.

/** withApp, and every chat batch still waiting is sent before its db closes. */
function withDm(fn: (ctx: AppCtx<SentPush>) => Promise<void>) {
  return withApp(async (ctx) => {
    try {
      await fn(ctx);
    } finally {
      await flushChatNotices(true);
    }
  }, { sent: "envelope", env: { GIPHY_API_KEY: "test-giphy-key" }, giphyFetch: async () => { throw new Error("no Giphy call is expected here"); } });
}

type Person = { token: string; user: { id: string; name: string } };

async function signUp(port: number, name: string, code?: string): Promise<Person> {
  const person: Person = await api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name, ...(code ? { code } : {}) }, status: 201 });
  await api(port, "POST", "/api/push/subscribe", {
    token: person.token,
    body: { endpoint: `https://push.example/${person.user.id}`, keys: { p256dh: "p", auth: "a" } },
    status: 204,
  });
  return person;
}

/** Alice, Bea and Cleo share one circle. Dina is alone in another. */
async function setup(port: number) {
  const alice = await signUp(port, "Alice");
  const created = await api(port, "POST", "/api/circles", { token: alice.token, body: { name: "friends" }, status: 201 });
  const bea = await signUp(port, "Bea", created.circle.inviteCode);
  const cleo = await signUp(port, "Cleo", created.circle.inviteCode);
  const dina = await signUp(port, "Dina");
  await api(port, "POST", "/api/circles", { token: dina.token, body: { name: "elsewhere" }, status: 201 });
  return { alice, bea, cleo, dina, circleId: created.circle.id as string };
}

const send = (port: number, from: Person, to: Person, body: Record<string, unknown>, status = 201) =>
  api(port, "POST", `/api/dms/${to.user.id}/chat`, { token: from.token, body, status });
const read = (port: number, from: Person, to: Person, status = 200) =>
  api(port, "GET", `/api/dms/${to.user.id}/chat`, { token: from.token, status });

test("a dm goes from one person to the other: unread shows in the inbox and the chat summary until it is read", async () => {
  await withDm(async ({ port, advance }) => {
    const { alice, bea } = await setup(port);
    advance(1000);
    const sent = await send(port, alice, bea, { text: "  hi Bea  " });
    assert.equal(sent.chat.kind, "dm");
    assert.equal(sent.chat.title, "Bea");
    assert.deepEqual(sent.chat.participants.map((person: { name: string }) => person.name).sort(), ["Alice", "Bea"]);
    assert.deepEqual(sent.chat.messages.map((message: { text: string; mine: boolean }) => [message.text, message.mine]), [["hi Bea", true]]);

    const inbox = await api(port, "GET", "/api/dms", { token: bea.token, status: 200 });
    assert.equal(inbox.unread, 1);
    assert.equal(inbox.conversations.length, 1);
    const row = inbox.conversations[0];
    assert.deepEqual([row.userId, row.name, row.preview, row.previewBy, row.unread], [alice.user.id, "Alice", "hi Bea", "Alice", 1]);
    assert.match(row.color, /^#/);
    assert.equal(typeof row.lastAt, "number");
    const summary = await api(port, "GET", "/api/chats", { token: bea.token, status: 200 });
    assert.equal(summary.dmUnread, 1);
    assert.equal(summary.circle.unread, 0);
    assert.deepEqual(Object.values(summary.unreadByCircle), [0]);

    const opened = await read(port, bea, alice);
    assert.equal(opened.chat.title, "Alice");
    assert.equal((await api(port, "GET", "/api/dms", { token: bea.token })).unread, 0);
    assert.equal((await api(port, "GET", "/api/chats", { token: bea.token })).dmUnread, 0);

    advance(1000);
    await send(port, bea, alice, { text: "hi Alice", replyTo: opened.chat.messages[0].id });
    const back = await api(port, "GET", "/api/dms", { token: alice.token });
    assert.deepEqual(back.conversations.map((item: { name: string; preview: string; unread: number }) => [item.name, item.preview, item.unread]), [["Bea", "hi Alice", 1]]);
    const thread = await read(port, alice, bea);
    assert.deepEqual(thread.chat.messages.map((message: { text: string }) => message.text), ["hi Bea", "hi Alice"]);
    assert.equal(thread.chat.messages[1].replyTo.text, "hi Bea");
  });
});

test("the thread is one per pair and the inbox lists newest first", async () => {
  await withDm(async ({ port, db, advance }) => {
    const { alice, bea, cleo } = await setup(port);
    await send(port, alice, bea, { text: "one" });
    advance(1000);
    await send(port, cleo, alice, { text: "two" });
    advance(1000);
    await send(port, bea, alice, { text: "three" });
    const inbox = await api(port, "GET", "/api/dms", { token: alice.token });
    assert.deepEqual(inbox.conversations.map((item: { name: string }) => item.name), ["Bea", "Cleo"]);
    const key = [alice.user.id, bea.user.id].sort().join(":");
    const rows = db.prepare("SELECT kind, ref_id, title FROM chats WHERE kind = 'dm' AND ref_id = ?").all(key);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].title, "");
  });
});

test("a third member cannot read, edit, delete or react to a dm, and never sees it anywhere", async () => {
  await withDm(async ({ port }) => {
    const { alice, bea, cleo } = await setup(port);
    const sent = await send(port, alice, bea, { text: "secret plans" });
    const messageId = sent.chat.messages[0].id;
    const beaReply = (await send(port, bea, alice, { text: "ok" })).chat.messages[1].id;

    const mine = await read(port, cleo, alice);
    assert.deepEqual(mine.chat.messages, []);
    assert.equal(mine.chat.id === sent.chat.id, false);
    assert.deepEqual((await api(port, "GET", "/api/dms", { token: cleo.token })).conversations, []);
    const summary = await api(port, "GET", "/api/chats", { token: cleo.token });
    assert.equal(summary.dmUnread, 0);
    assert.deepEqual(summary.events, []);
    assert.deepEqual(Object.values(summary.unreadByCircle), [0]);
    const circleChat = await api(port, "GET", "/api/circles/chat", { token: cleo.token });
    assert.deepEqual(circleChat.chat.messages, []);
    const alerts = await api(port, "GET", "/api/notifications", { token: cleo.token });
    assert.deepEqual(alerts.notifications.filter((note: { kind: string }) => note.kind === "chat"), []);
    assert.equal((await api({ port }, "POST", `/api/chats/${sent.chat.id}/mute`, { token: cleo.token, body: { muted: true } })).status, 404);

    assert.equal((await api({ port }, "PATCH", `/api/messages/${messageId}`, { token: cleo.token, body: { text: "x" } })).status, 404);
    assert.equal((await api({ port }, "DELETE", `/api/messages/${messageId}`, { token: cleo.token })).status, 404);
    assert.equal((await api({ port }, "POST", `/api/messages/${messageId}/reactions`, { token: cleo.token, body: { emoji: "👍" } })).status, 404);
    // The circle admin has no say in a dm either, and the other person cannot edit your words.
    assert.equal((await api({ port }, "DELETE", `/api/messages/${beaReply}`, { token: alice.token })).status, 403);
    assert.equal((await api({ port }, "PATCH", `/api/messages/${messageId}`, { token: bea.token, body: { text: "x" } })).status, 403);
    const asAdmin = await api(port, "GET", "/api/dms", { token: alice.token });
    assert.equal(asAdmin.conversations.length, 1);
    assert.equal((await api(port, "GET", "/api/chats", { token: alice.token })).events.length, 0);
    // The two people can react, and it stays in their thread.
    assert.equal((await api({ port }, "POST", `/api/messages/${messageId}/reactions`, { token: bea.token, body: { emoji: "👍" } })).status, 200);
  });
});

test("you cannot message a stranger, yourself or an unknown person", async () => {
  await withDm(async ({ port }) => {
    const { alice, dina } = await setup(port);
    const toStranger = await api({ port }, "POST", `/api/dms/${dina.user.id}/chat`, { token: alice.token, body: { text: "hi" } });
    assert.deepEqual([toStranger.status, toStranger.json.error], [404, "chat not found"]);
    const fromStranger = await api({ port }, "POST", `/api/dms/${alice.user.id}/chat`, { token: dina.token, body: { text: "hi" } });
    assert.deepEqual([fromStranger.status, fromStranger.json.error], [404, "chat not found"]);
    assert.equal((await api({ port }, "GET", `/api/dms/${dina.user.id}/chat`, { token: alice.token })).status, 404);
    const unknown = await api({ port }, "POST", "/api/dms/nobody/chat", { token: alice.token, body: { text: "hi" } });
    assert.deepEqual([unknown.status, unknown.json.error], [404, "chat not found"]);
    assert.equal((await api({ port }, "POST", `/api/dms/${alice.user.id}/chat`, { token: alice.token, body: { text: "hi" } })).status, 400);
    assert.deepEqual((await api(port, "GET", "/api/dms", { token: dina.token })).conversations, []);
  });
});

test("a dm takes text and a GIF but no poll, bill or photo field, and its length rule is the circle chat's", async () => {
  await withDm(async ({ port }) => {
    const { alice, bea } = await setup(port);
    const gif = { id: "g1", title: "x", width: 10, height: 10, url: "https://media.giphy.com/media/g1/giphy.gif" };
    const sent = await send(port, alice, bea, { gif });
    assert.deepEqual(sent.chat.messages.map((message: { gif?: { id: string } }) => message.gif?.id), ["g1"]);
    const bad = { ...gif, url: "https://example.com/g1.gif" };
    assert.equal((await api({ port }, "POST", `/api/dms/${bea.user.id}/chat`, { token: alice.token, body: { gif: bad } })).status, 400, "a GIF from elsewhere is refused");
    for (const extra of [{ poll: { question: "q?", options: ["a", "b"] } }, { bill: { total: 10 } }, { photo: "data" }]) {
      const result = await api({ port }, "POST", `/api/dms/${bea.user.id}/chat`, { token: alice.token, body: { text: "hi", ...extra } });
      assert.equal(result.status, 400, JSON.stringify(extra));
    }
    const long = "x".repeat(1001);
    const circle = await api({ port }, "POST", "/api/circles/chat", { token: alice.token, body: { text: long } });
    const dm = await api({ port }, "POST", `/api/dms/${bea.user.id}/chat`, { token: alice.token, body: { text: long } });
    assert.equal(dm.status, 400);
    assert.deepEqual(dm.json, circle.json);
    assert.equal((await api({ port }, "POST", `/api/dms/${bea.user.id}/chat`, { token: alice.token, body: { text: "   " } })).status, 400);
    assert.equal((await api({ port }, "POST", `/api/dms/${bea.user.id}/chat`, { token: alice.token, body: { text: "x".repeat(1000) } })).status, 201);
  });
});

test("after the last shared circle is gone, the old thread can be read but not written", async () => {
  await withDm(async ({ port }) => {
    const { alice, bea } = await setup(port);
    await send(port, alice, bea, { text: "before" });
    await api(port, "POST", "/api/circles/leave", { token: bea.token, status: 200 });
    const blocked = await api({ port }, "POST", `/api/dms/${bea.user.id}/chat`, { token: alice.token, body: { text: "still there?" } });
    assert.deepEqual([blocked.status, blocked.json.error], [403, "You no longer share a circle."]);
    const fromBea = await api({ port }, "POST", `/api/dms/${alice.user.id}/chat`, { token: bea.token, body: { text: "bye" } });
    assert.deepEqual([fromBea.status, fromBea.json.error], [403, "You no longer share a circle."]);
    for (const [reader, other] of [[alice, bea], [bea, alice]] as const) {
      const thread = await read(port, reader, other);
      assert.deepEqual(thread.chat.messages.map((message: { text: string }) => message.text), ["before"]);
    }
    assert.equal((await api(port, "GET", "/api/dms", { token: bea.token })).conversations.length, 1);
  });
});

test("deleting the circle a dm was started in keeps the thread when the pair still share another circle", async () => {
  await withDm(async ({ port }) => {
    const { alice, bea, circleId } = await setup(port);
    await send(port, alice, bea, { text: "kept" });
    const other = await api(port, "POST", "/api/circles", { token: alice.token, body: { name: "second" }, status: 201 });
    await api(port, "POST", "/api/circles/join", { token: bea.token, body: { code: other.circle.inviteCode }, status: 200 });
    await api(port, "DELETE", `/api/circles?circle=${circleId}`, { token: alice.token, status: 200 });
    const thread = await read(port, bea, alice);
    assert.deepEqual(thread.chat.messages.map((message: { text: string }) => message.text), ["kept"]);
    await send(port, bea, alice, { text: "still here" });
  });
});

test("a new dm pushes the recipient once, with the sender as title and a link into the dm, and a mute stops it", async () => {
  await withDm(async ({ port, db, sent }) => {
    const { alice, bea, cleo } = await setup(port);
    sent.length = 0;
    await send(port, alice, bea, { text: "dinner at 7 <b>?</b>" });
    await flushChatNotices(true);
    const mine = (person: Person) => sent.filter((item) => item.endpoint.includes(person.user.id));
    assert.equal(mine(bea).length, 1);
    assert.equal(mine(bea)[0].payload.title, "Alice");
    assert.equal(mine(bea)[0].payload.body, "dinner at 7 <b>?</b>");
    assert.equal(mine(bea)[0].payload.url, `/?chat=${encodeURIComponent(`dm:${alice.user.id}`)}`);
    assert.deepEqual([mine(alice).length, mine(cleo).length], [0, 0]);
    const alerts = db.prepare("SELECT title, body, kind, ref_id FROM notifications WHERE user_id = ?").all(bea.user.id) as Array<{ title: string; body: string; kind: string; ref_id: string }>;
    assert.deepEqual(alerts.filter((row) => row.kind === "chat").map((row) => [row.title, row.body, row.ref_id]), [["Alice", "dinner at 7 <b>?</b>", `dm:${alice.user.id}`]]);

    // Reading the dm clears its alert.
    const thread = await read(port, bea, alice);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND kind = 'chat'").get(bea.user.id)?.n, 0);

    await api(port, "POST", `/api/chats/${thread.chat.id}/mute`, { token: bea.token, body: { muted: true }, status: 204 });
    sent.length = 0;
    await send(port, alice, bea, { text: "ping" });
    await flushChatNotices(true);
    assert.deepEqual(mine(bea), []);
  });
});
