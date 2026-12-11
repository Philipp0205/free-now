import assert from "node:assert/strict";
import test from "node:test";
import type { DatabaseSync } from "node:sqlite";
import { HISTORY_DAYS, migrateTacoPoints, openDb, sweep } from "../../src/db.js";
import { addDays } from "../../src/lib/time.js";
import { LEVELS, awardTacoPoints, tacoFor, tacoLevelsForCircle, tacoStatus } from "../../src/social/taco.js";

const NOW = Date.parse("2026-06-10T12:00:00.000Z");
const TODAY = "2026-06-10";
const HOUR = 60 * 60 * 1000;

function setup() {
  const db = openDb(":memory:");
  for (const id of ["ana", "ben", "cy"]) {
    db.prepare("INSERT INTO users (id, name, token_hash, buzz_token, created_at) VALUES (?, ?, ?, ?, ?)").run(id, id, `h-${id}`, `b-${id}`, NOW);
  }
  db.prepare("INSERT INTO circles (id, name, invite_code, created_by, created_at) VALUES ('c1', 'friends', 'CODE1', 'ana', ?)").run(NOW);
  for (const id of ["ana", "ben"]) {
    db.prepare("INSERT INTO memberships (user_id, circle_id, joined_at) VALUES (?, 'c1', ?)").run(id, NOW);
  }
  return db;
}

function plan(db: DatabaseSync, id: string, creator: string, forDate: string, endedAt: number | null = null) {
  db.prepare("INSERT INTO plans (id, circle_id, creator_id, note, for_date, created_at, ended_at) VALUES (?, 'c1', ?, 'x', ?, ?, ?)").run(id, creator, forDate, NOW, endedAt);
}

function social(db: DatabaseSync, id: string, creator: string, startsAt: number | null, createdAt = NOW - 5 * HOUR) {
  db.prepare("INSERT INTO socials (id, circle_id, creator_id, created_at, expires_at, last_notified_at, starts_at) VALUES (?, 'c1', ?, ?, ?, ?, ?)").run(id, creator, createdAt, createdAt + 9 * HOUR, createdAt, startsAt);
}

function join(db: DatabaseSync, kind: "plan" | "social", eventId: string, userId: string, reply = "coming", blocked = 0) {
  const table = kind === "plan" ? "plan_joins" : "social_joins";
  const column = kind === "plan" ? "plan_id" : "social_id";
  db.prepare(`INSERT INTO ${table} (${column}, user_id, joined_at, reply, blocked) VALUES (?, ?, ?, ?, ?)`).run(eventId, userId, NOW, reply, blocked);
}

const points = (db: DatabaseSync, userId: string, now = NOW) => tacoFor(db, userId, now).points;

test("tacoStatus: every threshold and the step just below it", () => {
  const expected = [
    [0, 0, "Empty shell"],
    [2, 0, "Empty shell"],
    [3, 1, "Meat"],
    [7, 1, "Meat"],
    [8, 2, "Lettuce"],
    [14, 2, "Lettuce"],
    [15, 3, "Cheese"],
    [24, 3, "Cheese"],
    [29, 3, "Cheese"],
    [30, 4, "Tomato"],
    [59, 4, "Tomato"],
    [60, 5, "Salsa"],
    [119, 5, "Salsa"],
    [120, 6, "Fully loaded"],
    [500, 6, "Fully loaded"],
  ] as const;
  for (const [total, level, name] of expected) {
    const status = tacoStatus(total);
    assert.equal(status.level, level, `${total} points`);
    assert.equal(status.name, name, `${total} points`);
    assert.equal(status.points, total);
  }
  assert.equal(LEVELS.length, 7);
});

test("tacoStatus: next step, points to next and progress", () => {
  assert.deepEqual(tacoStatus(0), { points: 0, level: 0, name: "Empty shell", next: { name: "Meat", at: 3 }, pointsToNext: 3, progress: 0 });
  const mid = tacoStatus(6);
  assert.deepEqual(mid.next, { name: "Lettuce", at: 8 });
  assert.equal(mid.pointsToNext, 2);
  assert.equal(mid.progress, 0.6);
  assert.equal(tacoStatus(8).progress, 0);
  const maxed = tacoStatus(120);
  assert.equal(maxed.next, null);
  assert.equal(maxed.pointsToNext, 0);
  assert.equal(maxed.progress, 1);
  assert.equal(tacoStatus(-4).points, 0);
});

test("a joined event that happened counts once, however often it runs", () => {
  const db = setup();
  plan(db, "p1", "ana", "2026-06-09");
  social(db, "s1", "ana", NOW - HOUR);
  join(db, "plan", "p1", "ben");
  join(db, "social", "s1", "ben");
  awardTacoPoints(db, NOW, TODAY);
  awardTacoPoints(db, NOW + HOUR, TODAY);
  awardTacoPoints(db, NOW + 2 * HOUR, TODAY, "ben");
  assert.equal(points(db, "ben"), 2);
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM taco_points WHERE user_id = 'ben'").get() as { n: number }).n, 2);
});

test("a plan today, or an ended plan, has happened; a later plan has not", () => {
  const db = setup();
  plan(db, "today", "ana", TODAY);
  plan(db, "ended", "ana", "2026-06-20", NOW - HOUR);
  plan(db, "later", "ana", "2026-06-11");
  for (const id of ["today", "ended", "later"]) join(db, "plan", id, "ben");
  awardTacoPoints(db, NOW, TODAY);
  assert.equal(points(db, "ben"), 2);
});

test("a social counts from starts_at, or created_at when it has none, never before", () => {
  const db = setup();
  social(db, "started", "ana", NOW - 1);
  social(db, "now", "ana", NOW);
  social(db, "future", "ana", NOW + 1);
  social(db, "nostart", "ana", null, NOW - HOUR);
  social(db, "nostart-future", "ana", null, NOW + HOUR);
  for (const id of ["started", "now", "future", "nostart", "nostart-future"]) join(db, "social", id, "ben");
  awardTacoPoints(db, NOW, TODAY);
  assert.equal(points(db, "ben"), 3);
});

test("maybe, cant, removed, blocked and missing joins do not count; coming, join and in do", () => {
  const db = setup();
  const replies = ["maybe", "cant", "removed", "coming", "join", "in"];
  replies.forEach((reply, i) => {
    plan(db, `p${i}`, "ana", "2026-06-09");
    join(db, "plan", `p${i}`, "ben", reply);
  });
  plan(db, "blocked", "ana", "2026-06-09");
  join(db, "plan", "blocked", "ben", "coming", 1);
  plan(db, "left", "ana", "2026-06-09");
  awardTacoPoints(db, NOW, TODAY);
  assert.equal(points(db, "ben"), 3);
});

test("hosting earns host points even without guests, and a host's own join row earns nothing", () => {
  const db = setup();
  plan(db, "p1", "ana", "2026-06-09");
  social(db, "s1", "ana", NOW - HOUR);
  social(db, "s2", "ana", NOW - HOUR);
  join(db, "social", "s1", "ana");
  awardTacoPoints(db, NOW, TODAY);
  assert.equal(points(db, "ana"), 9, "three hosted events at 3 each, no self-join credit");
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM taco_points WHERE role = 'join'").get() as { n: number }).n, 0);
  plan(db, "future", "ana", "2026-06-30");
  awardTacoPoints(db, NOW, TODAY);
  assert.equal(points(db, "ana"), 9, "a future event gives nothing, not even for hosting");
});

test("host points grow by 1 per other guest who is in, capped at 5, ignoring maybe, blocked and the host", () => {
  const db = setup();
  for (const id of ["d", "e", "f", "g", "h", "i"]) {
    db.prepare("INSERT INTO users (id, name, token_hash, buzz_token, created_at) VALUES (?, ?, ?, ?, ?)").run(id, id, `h-${id}`, `b-${id}`, NOW);
  }
  plan(db, "small", "ana", "2026-06-09");
  join(db, "plan", "small", "ben");
  join(db, "plan", "small", "cy", "maybe");
  join(db, "plan", "small", "d", "coming", 1);
  join(db, "plan", "small", "ana");
  plan(db, "big", "ben", "2026-06-09");
  for (const id of ["ana", "cy", "d", "e", "f", "g", "h"]) join(db, "plan", "big", id);
  awardTacoPoints(db, NOW, TODAY);
  const host = (user: string, event: string) =>
    (db.prepare("SELECT points FROM taco_points WHERE user_id = ? AND event_id = ? AND role = 'host'").get(user, event) as { points: number }).points;
  assert.equal(host("ana", "small"), 4, "3 plus 1 for ben only");
  assert.equal(host("ben", "big"), 8, "3 plus the 5 cap, though 7 guests came");
});

test("a join row is worth 1 and is stamped with when the event happened, not when it was seen", () => {
  const db = setup();
  social(db, "old", "ana", NOW - 10 * 24 * HOUR);
  plan(db, "ended", "ana", "2026-06-20", NOW - 3 * 24 * HOUR);
  plan(db, "dated", "ana", "2026-06-01");
  for (const id of ["old", "ended", "dated"]) join(db, id === "old" ? "social" : "plan", id, "ben");
  awardTacoPoints(db, NOW, TODAY);
  const at = (event: string) => (db.prepare("SELECT earned_at AS t FROM taco_points WHERE user_id = 'ben' AND event_id = ?").get(event) as { t: number }).t;
  assert.equal(at("old"), NOW - 10 * 24 * HOUR);
  assert.equal(at("ended"), NOW - 3 * 24 * HOUR);
  assert.equal(at("dated"), Date.parse("2026-06-01T00:00:00.000Z"));
});

test("an event deleted before it starts earns nothing", () => {
  const db = setup();
  social(db, "soon", "ana", NOW + 2 * HOUR);
  join(db, "social", "soon", "ben");
  awardTacoPoints(db, NOW, TODAY);
  db.prepare("DELETE FROM social_joins WHERE social_id = 'soon'").run();
  db.prepare("DELETE FROM socials WHERE id = 'soon'").run();
  awardTacoPoints(db, NOW + 5 * HOUR, TODAY);
  assert.equal(points(db, "ben", NOW + 5 * HOUR), 0);
  assert.equal(points(db, "ana", NOW + 5 * HOUR), 0);
});

test("window: points 59 days old count and 61 days old do not", () => {
  const db = setup();
  social(db, "recent", "ana", NOW - 59 * 24 * HOUR);
  social(db, "stale", "ana", NOW - 61 * 24 * HOUR);
  join(db, "social", "recent", "ben");
  join(db, "social", "stale", "ben");
  awardTacoPoints(db, NOW, TODAY);
  assert.equal(points(db, "ben"), 1);
  assert.equal(points(db, "ana"), 4, "the host row of the recent event, 3 plus 1 guest, not the stale one");
});

test("decay: the same person drops a level as time passes", () => {
  const db = setup();
  for (let i = 0; i < 3; i += 1) {
    social(db, `s${i}`, "ana", NOW - (10 + i) * 24 * HOUR);
    join(db, "social", `s${i}`, "ben");
  }
  awardTacoPoints(db, NOW, TODAY);
  assert.equal(tacoFor(db, "ben", NOW).level, 1);
  assert.equal(tacoLevelsForCircle(db, "c1", NOW).get("ben")?.level, 1);
  const later = NOW + 51 * 24 * HOUR;
  assert.equal(tacoFor(db, "ben", later).level, 0, "the oldest point left the window");
  assert.equal(tacoLevelsForCircle(db, "c1", later + 20 * 24 * HOUR).has("ben"), false);
});

test("expiringSoon counts points leaving the window within 7 days, and the payload carries the rules", () => {
  const db = setup();
  social(db, "fading", "ana", NOW - 55 * 24 * HOUR);
  social(db, "fresh", "ana", NOW - 5 * 24 * HOUR);
  join(db, "social", "fading", "ben");
  join(db, "social", "fresh", "ben");
  awardTacoPoints(db, NOW, TODAY);
  const me = tacoFor(db, "ben", NOW);
  assert.equal(me.points, 2);
  assert.equal(me.expiringSoon, 1);
  assert.equal(me.windowDays, 60);
  assert.equal(me.rules.levels.length, 7);
  assert.deepEqual([me.rules.join, me.rules.host, me.rules.hostBonusPerGuest, me.rules.hostBonusCap], [1, 3, 1, 5]);
});

test("migration: old rows get the event time and new points, once, and swept rows keep theirs", () => {
  const db = setup();
  plan(db, "p1", "ana", "2026-06-01");
  join(db, "plan", "p1", "ben");
  join(db, "plan", "p1", "ana");
  const old = db.prepare("INSERT INTO taco_points (user_id, kind, event_id, role, earned_at, points) VALUES (?, ?, ?, ?, ?, ?)");
  old.run("ben", "plan", "p1", "join", NOW, 1);
  old.run("ana", "plan", "p1", "join", NOW, 1);
  old.run("ana", "plan", "p1", "host", NOW, 1);
  old.run("ana", "plan", "gone", "host", NOW, 1);
  old.run("ben", "plan", "gone", "join", NOW, 1);
  db.prepare("DELETE FROM app_meta WHERE key = 'taco_points_activity_v220'").run();
  migrateTacoPoints(db, NOW);
  migrateTacoPoints(db, NOW + 99 * HOUR);
  const rows = db.prepare("SELECT user_id AS u, event_id AS e, role AS r, earned_at AS t, points AS p FROM taco_points ORDER BY user_id, event_id, role").all();
  const day = Date.parse("2026-06-01T00:00:00.000Z");
  assert.deepEqual(rows.map((r) => ({ ...r })), [
    { u: "ana", e: "gone", r: "host", t: NOW, p: 3 },
    { u: "ana", e: "p1", r: "host", t: day, p: 4 },
    { u: "ben", e: "gone", r: "join", t: NOW, p: 1 },
    { u: "ben", e: "p1", r: "join", t: day, p: 1 },
  ]);
});

test("backfill: one run over existing rows awards everyone, and a scoped run only that user", () => {
  const db = setup();
  plan(db, "p1", "ana", "2026-06-01");
  social(db, "s1", "ben", NOW - 2 * HOUR);
  join(db, "plan", "p1", "ben");
  join(db, "plan", "p1", "cy");
  join(db, "social", "s1", "ana");
  awardTacoPoints(db, NOW, TODAY, "cy");
  assert.equal(points(db, "cy"), 1);
  assert.equal(points(db, "ben"), 0, "a scoped run leaves others alone");
  awardTacoPoints(db, NOW, TODAY);
  assert.equal(points(db, "ana"), 6, "host of p1 (3 plus 2 guests) plus joined s1");
  assert.equal(points(db, "ben"), 5, "joined p1 plus host of s1 (3 plus 1 guest)");
  assert.equal(points(db, "cy"), 1);
});

test("one person's points are not counted for another, and circle levels come from one query", () => {
  const db = setup();
  for (let i = 0; i < 3; i += 1) {
    plan(db, `p${i}`, "ana", "2026-06-09");
    join(db, "plan", `p${i}`, "ben");
  }
  awardTacoPoints(db, NOW, TODAY);
  assert.equal(points(db, "cy"), 0);
  assert.equal(points(db, "ben"), 3);
  const levels = tacoLevelsForCircle(db, "c1", NOW);
  assert.deepEqual(levels.get("ben"), { level: 1, name: "Meat" });
  assert.deepEqual(levels.get("ana"), { level: 2, name: "Lettuce" }, "three hosted events at 3 plus 1 guest");
  assert.equal(levels.has("cy"), false);
});

test("points survive the sweep that deletes the event", () => {
  const db = setup();
  const old = addDays(TODAY, -(HISTORY_DAYS + 5));
  plan(db, "old", "ana", old);
  join(db, "plan", "old", "ben");
  awardTacoPoints(db, NOW, TODAY);
  sweep(db, NOW, addDays(TODAY, -HISTORY_DAYS), TODAY);
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM plans").get() as { n: number }).n, 0, "the plan is gone");
  const then = Date.parse(`${old}T00:00:00.000Z`) + 24 * HOUR;
  assert.equal(points(db, "ben", then), 1);
  assert.equal(points(db, "ana", then), 4, "host 3 plus 1 guest");
  awardTacoPoints(db, NOW, TODAY);
  assert.equal(points(db, "ben", then), 1, "no double count after the sweep");
  assert.equal(points(db, "ben"), 0, "but it is long out of the window today");
});
