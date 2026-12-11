import assert from "node:assert/strict";
import test from "node:test";
import { flushChatNotices } from "../../src/chat/chat.js";
import { openDb } from "../../src/db.js";
import { awardTacoPoints } from "../../src/social/taco.js";
import { START, api, testEmail, withApp } from "../http.js";

const NOW = Date.parse("2026-06-10T12:00:00.000Z");
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

test("awarding points records them for the You screen but posts no chat line", () => {
  const db = openDb(":memory:");
  for (const id of ["ana", "ben"]) {
    db.prepare("INSERT INTO users (id, name, token_hash, buzz_token, created_at) VALUES (?, ?, ?, ?, ?)").run(id, id, `h-${id}`, `b-${id}`, NOW);
  }
  db.prepare("INSERT INTO circles (id, name, invite_code, created_by, created_at) VALUES ('c1', 'c1', 'c1', 'ana', ?)").run(NOW);
  for (const id of ["ana", "ben"]) db.prepare("INSERT INTO memberships (user_id, circle_id, joined_at) VALUES (?, 'c1', ?)").run(id, NOW);
  db.prepare("INSERT INTO socials (id, circle_id, creator_id, created_at, expires_at, last_notified_at, starts_at, note) VALUES ('s1', 'c1', 'ana', ?, ?, ?, ?, 'Taco night')").run(NOW - 5 * DAY, NOW + DAY, NOW, NOW - HOUR);
  db.prepare("INSERT INTO social_joins (social_id, user_id, joined_at, reply) VALUES ('s1', 'ben', ?, 'coming')").run(NOW);
  awardTacoPoints(db, NOW, "2026-06-10");
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM taco_points").get() as { n: number }).n, 2);
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM messages").get() as { n: number }).n, 0);
});

test("an old taco line in the circle chat still renders as a system line and takes a reaction", async () => {
  await withApp(async ({ port, db, sent }) => {
    const ana = await api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name: "Ana" }, status: 201 });
    const created = await api(port, "POST", "/api/circles", { token: ana.token, body: { name: "friends" }, status: 201 });
    const ben = await api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name: "Ben", code: created.circle.inviteCode }, status: 201 });
    await api(port, "POST", "/api/circles/chat", { token: ben.token, body: { text: "hi" }, status: 201 });
    const chat = db.prepare("SELECT id FROM chats WHERE circle_id = ? AND kind = 'circle'").get(created.circle.id) as { id: string };
    const body = JSON.stringify({ text: "Ana +3 for hosting Taco night", type: "points", level: 2, name: "Medium", points: 3 });
    db.prepare("INSERT INTO messages (id, chat_id, user_id, body, kind, created_at) VALUES ('old-taco', ?, ?, ?, 'taco', ?)").run(chat.id, ana.user.id, body, START);
    await flushChatNotices(true);
    sent.length = 0;

    const thread = (await api(port, "GET", "/api/circles/chat", { token: ben.token, status: 200 })).chat;
    const points = thread.messages.find((m: { taco: { type: string } | null }) => m.taco?.type === "points");
    assert.equal(points.system, true);
    assert.equal(points.text, "Ana +3 for hosting Taco night");
    await api(port, "POST", `/api/messages/${points.id}/reactions`, { token: ben.token, body: { emoji: "🔥" }, status: 200 });
    await api(port, "POST", "/api/circles/chat", { token: ben.token, body: { text: "nice", replyTo: points.id }, status: 400 });
  });
});
