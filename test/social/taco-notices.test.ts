import assert from "node:assert/strict";
import test from "node:test";
import type { DatabaseSync } from "node:sqlite";
import { flushChatNotices } from "../../src/chat/chat.js";
import { openDb } from "../../src/db.js";
import { awardTacoPoints } from "../../src/social/taco.js";
import { readTacoBody } from "../../src/social/taco-notices.js";
import { START, api, testEmail, withApp } from "../http.js";

const NOW = Date.parse("2026-06-10T12:00:00.000Z");
const TODAY = "2026-06-10";
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

function setup() {
  const db = openDb(":memory:");
  for (const id of ["ana", "ben", "cy"]) {
    db.prepare("INSERT INTO users (id, name, token_hash, buzz_token, created_at) VALUES (?, ?, ?, ?, ?)").run(id, id, `h-${id}`, `b-${id}`, NOW);
  }
  for (const [circle, members] of [["c1", ["ana", "ben"]], ["c2", ["ana", "ben", "cy"]]] as const) {
    db.prepare("INSERT INTO circles (id, name, invite_code, created_by, created_at) VALUES (?, ?, ?, 'ana', ?)").run(circle, circle, circle, NOW);
    for (const id of members) db.prepare("INSERT INTO memberships (user_id, circle_id, joined_at) VALUES (?, ?, ?)").run(id, circle, NOW);
  }
  return db;
}

function social(db: DatabaseSync, id: string, creator: string, startsAt: number, note = "Taco night", circle = "c1") {
  db.prepare("INSERT INTO socials (id, circle_id, creator_id, created_at, expires_at, last_notified_at, starts_at, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(id, circle, creator, NOW - 5 * DAY, NOW + DAY, NOW, startsAt, note);
}

function join(db: DatabaseSync, id: string, userId: string) {
  db.prepare("INSERT INTO social_joins (social_id, user_id, joined_at, reply) VALUES (?, ?, ?, 'coming')").run(id, userId, NOW);
}

/** Every taco line of one type in the chat of a circle, as [text, type, user]. */
function lines(db: DatabaseSync, circle = "c1", type = "points") {
  const rows = db.prepare(
    `SELECT m.body, m.user_id AS u FROM messages m JOIN chats c ON c.id = m.chat_id
     WHERE m.kind = 'taco' AND c.kind = 'circle' AND c.circle_id = ? ORDER BY m.rowid`,
  ).all(circle) as Array<{ body: string; u: string }>;
  return rows.map((row) => [readTacoBody(row.body)!.text, readTacoBody(row.body)!.type, row.u]).filter((line) => line[1] === type);
}

test("a host gets a points line with the bonus, a guest gets a join line, only in the circle chat", () => {
  const db = setup();
  social(db, "s1", "ana", NOW - HOUR);
  join(db, "s1", "ben");
  awardTacoPoints(db, NOW, TODAY);
  assert.deepEqual(lines(db), [
    ["ben +1 for Taco night", "points", "ben"],
    ["ana +4 for hosting Taco night", "points", "ana"],
  ]);
  const kinds = db.prepare("SELECT DISTINCT c.kind FROM messages m JOIN chats c ON c.id = m.chat_id WHERE m.kind = 'taco'").all();
  assert.deepEqual(kinds.map((row) => ({ ...row })), [{ kind: "circle" }]);
});

test("one line per person per event: a second pass updates it and never duplicates", () => {
  const db = setup();
  social(db, "s1", "ana", NOW - HOUR);
  awardTacoPoints(db, NOW, TODAY);
  awardTacoPoints(db, NOW + HOUR, TODAY);
  assert.equal(lines(db).length, 1);
  db.prepare("DELETE FROM taco_points WHERE user_id = 'ana'").run();
  join(db, "s1", "ben");
  awardTacoPoints(db, NOW + 2 * HOUR, TODAY);
  assert.deepEqual(lines(db).map((line) => line[0]), ["ana +4 for hosting Taco night", "ben +1 for Taco night"]);
  const mapped = (db.prepare("SELECT COUNT(*) AS n FROM taco_notices").get() as { n: number }).n;
  assert.equal(mapped, 2);
});

test("a plan posts into every circle it belongs to, and only where the person is a member", () => {
  const db = setup();
  db.prepare("INSERT INTO plans (id, circle_id, creator_id, note, for_date, created_at) VALUES ('p1', 'c1', 'ana', 'Picnic', '2026-06-10', ?)").run(NOW);
  db.prepare("INSERT INTO plan_circles (plan_id, circle_id, added_at) VALUES ('p1', 'c2', ?)").run(NOW);
  db.prepare("INSERT INTO plan_joins (plan_id, user_id, joined_at, reply) VALUES ('p1', 'cy', ?, 'coming')").run(NOW);
  awardTacoPoints(db, NOW, TODAY);
  const points = (circle: string) => lines(db, circle).map((line) => line[0]);
  assert.deepEqual(points("c1"), ["ana +4 for hosting Picnic"], "cy is not in c1");
  assert.deepEqual(points("c2"), ["cy +1 for Picnic", "ana +4 for hosting Picnic"]);
});

test("no line for old rows, but the points still count", () => {
  const db = setup();
  social(db, "old", "ana", NOW - 3 * DAY);
  join(db, "old", "ben");
  social(db, "fresh", "ana", NOW - DAY, "Fresh");
  awardTacoPoints(db, NOW, TODAY);
  assert.deepEqual(lines(db).map((line) => line[0]), ["ana +3 for hosting Fresh"]);
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM taco_points").get() as { n: number }).n, 3);
});

test("no line when there are no points", () => {
  const db = setup();
  social(db, "s1", "ana", NOW - HOUR);
  db.prepare("INSERT INTO social_joins (social_id, user_id, joined_at, reply) VALUES ('s1', 'ben', ?, 'maybe')").run(NOW);
  awardTacoPoints(db, NOW, TODAY);
  assert.deepEqual(lines(db).map((line) => line[0]), ["ana +3 for hosting Taco night"]);
});

test("a level line follows when the level goes up, and none when points only expired", () => {
  const db = setup();
  for (const id of ["a", "b", "c"]) {
    social(db, id, "ana", NOW - HOUR);
    join(db, id, "ben");
  }
  awardTacoPoints(db, NOW, TODAY);
  const levels = lines(db, "c1", "level");
  assert.deepEqual(levels.map((line) => [line[0], line[2]]), [["ben reached level 1 · Meat", "ben"], ["ana reached level 2 · Lettuce", "ana"]]);

  const later = NOW + 70 * DAY;
  social(db, "z", "cy", later - HOUR, "Late", "c2");
  join(db, "z", "ben");
  awardTacoPoints(db, later, "2026-08-19");
  assert.ok(lines(db, "c2").some((line) => line[0] === "ben +1 for Late"), "the new points line still posts");
  assert.deepEqual(lines(db, "c2", "level").filter((line) => line[2] === "ben"), [], "ben's old points left the window, so level 0 stays level 0");
});

test("the circle chat thread flags taco lines, they stay unread-free and silent, and they take a reaction", async () => {
  await withApp(async ({ port, db, sent }) => {
    const ana = await api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name: "Ana" }, status: 201 });
    const created = await api(port, "POST", "/api/circles", { token: ana.token, body: { name: "friends" }, status: 201 });
    const ben = await api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name: "Ben", code: created.circle.inviteCode }, status: 201 });
    for (const person of [ana, ben]) {
      await api(port, "POST", "/api/push/subscribe", { token: person.token, body: { endpoint: `https://push.example/${person.user.id}`, keys: { p256dh: "p", auth: "a" } }, status: 204 });
    }
    const anaId = ana.user.id as string;
    db.prepare("INSERT INTO socials (id, circle_id, creator_id, created_at, expires_at, last_notified_at, starts_at, note) VALUES ('s1', ?, ?, ?, ?, ?, ?, 'Taco night')").run(created.circle.id, anaId, START - 2 * HOUR, START + DAY, START, START - HOUR);
    for (const id of ["a", "b"]) {
      db.prepare("INSERT INTO socials (id, circle_id, creator_id, created_at, expires_at, last_notified_at, starts_at, note) VALUES (?, ?, ?, ?, ?, ?, ?, 'More')").run(id, created.circle.id, anaId, START - 2 * HOUR, START + DAY, START, START - HOUR);
    }
    awardTacoPoints(db, START, "2026-06-01");
    await flushChatNotices(true);
    assert.deepEqual(sent, [], "no push for taco lines");

    const summary = await api(port, "GET", "/api/chats", { token: ben.token, status: 200 });
    assert.equal(summary.circle.unread, 0);
    assert.equal(summary.unreadByCircle[created.circle.id], 0);

    const thread = (await api(port, "GET", "/api/circles/chat", { token: ben.token, status: 200 })).chat;
    const points = thread.messages.find((m: { taco: { type: string } | null }) => m.taco?.type === "points");
    const level = thread.messages.find((m: { taco: { type: string } | null }) => m.taco?.type === "level");
    assert.equal(points.system, true);
    assert.equal(points.text, "Ana +3 for hosting Taco night");
    assert.deepEqual(points.taco, { type: "points", level: 2, name: "Lettuce", points: 3 });
    assert.equal(level.text, "Ana reached level 2 · Lettuce");
    assert.deepEqual(level.taco, { type: "level", level: 2, name: "Lettuce", points: 0 });

    await api(port, "POST", `/api/messages/${points.id}/reactions`, { token: ben.token, body: { emoji: "🔥" }, status: 200 });
    await api(port, "POST", "/api/circles/chat", { token: ben.token, body: { text: "nice", replyTo: points.id }, status: 400 });
  });
});
