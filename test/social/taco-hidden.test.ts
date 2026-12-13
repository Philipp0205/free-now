import assert from "node:assert/strict";
import test from "node:test";
import { flushChatNotices } from "../../src/chat/chat.js";
import { START, api, testEmail, withApp } from "../http.js";

test("GET /api/me has no per-user taco field", async () => {
  await withApp(async ({ port }) => {
    const ana = await api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name: "Ana" }, status: 201 });
    await api(port, "POST", "/api/circles", { token: ana.token, body: { name: "friends" }, status: 201 });
    const me = await api(port, "GET", "/api/me", { token: ana.token, status: 200 });
    assert.equal("taco" in me, false);
    assert.equal(typeof me.circle.heat.level, "number", "the circle taco stays");
  });
});

test("old taco chat lines are kept in the db but hidden from the thread and the unread count", async () => {
  await withApp(async ({ port, db, sent }) => {
    const ana = await api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name: "Ana" }, status: 201 });
    const created = await api(port, "POST", "/api/circles", { token: ana.token, body: { name: "friends" }, status: 201 });
    const ben = await api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name: "Ben", code: created.circle.inviteCode }, status: 201 });
    await api(port, "POST", "/api/circles/chat", { token: ben.token, body: { text: "hi" }, status: 201 });
    const chat = db.prepare("SELECT id FROM chats WHERE circle_id = ? AND kind = 'circle'").get(created.circle.id) as { id: string };
    const body = JSON.stringify({ text: "Ana reached level 4", type: "level", level: 4, name: "Hot", points: 0 });
    db.prepare("INSERT INTO messages (id, chat_id, user_id, body, kind, created_at) VALUES ('old-taco', ?, ?, ?, 'taco', ?)").run(chat.id, ana.user.id, body, START);
    await flushChatNotices(true);
    sent.length = 0;

    const thread = (await api(port, "GET", "/api/circles/chat", { token: ben.token, status: 200 })).chat;
    assert.deepEqual(thread.messages.map((m: { text: string }) => m.text), ["hi"]);
    const summary = await api(port, "GET", "/api/chats", { token: ben.token, status: 200 });
    assert.equal(summary.circle.unread, 0);
    assert.equal((db.prepare("SELECT COUNT(*) AS n FROM messages WHERE kind = 'taco'").get() as { n: number }).n, 1, "the row stays");
  });
});
