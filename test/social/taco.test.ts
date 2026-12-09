import assert from "node:assert/strict";
import test from "node:test";
import type { DatabaseSync } from "node:sqlite";
import { HISTORY_DAYS, openDb, sweep } from "../../src/db.js";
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

const points = (db: DatabaseSync, userId: string) => tacoFor(db, userId).points;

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
    [25, 4, "Tomato"],
    [39, 4, "Tomato"],
    [40, 5, "Salsa"],
    [59, 5, "Salsa"],
    [60, 6, "Fully loaded"],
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
  const maxed = tacoStatus(60);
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

test("hosting is a bonus point, even without joining, and host plus join is 2", () => {
  const db = setup();
  plan(db, "p1", "ana", "2026-06-09");
  social(db, "s1", "ana", NOW - HOUR);
  social(db, "s2", "ana", NOW - HOUR);
  join(db, "social", "s1", "ana");
  awardTacoPoints(db, NOW, TODAY);
  assert.equal(points(db, "ana"), 4, "p1 host, s1 host and join, s2 host");
  plan(db, "future", "ana", "2026-06-30");
  awardTacoPoints(db, NOW, TODAY);
  assert.equal(points(db, "ana"), 4, "a future event gives nothing, not even for hosting");
});

test("points survive the sweep that deletes the event", () => {
  const db = setup();
  const old = addDays(TODAY, -(HISTORY_DAYS + 5));
  plan(db, "old", "ana", old);
  join(db, "plan", "old", "ben");
  awardTacoPoints(db, NOW, TODAY);
  sweep(db, NOW, addDays(TODAY, -HISTORY_DAYS), TODAY);
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM plans").get() as { n: number }).n, 0, "the plan is gone");
  assert.equal(points(db, "ben"), 1);
  assert.equal(points(db, "ana"), 1);
  awardTacoPoints(db, NOW, TODAY);
  assert.equal(points(db, "ben"), 1, "no double count after the sweep");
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
  assert.equal(points(db, "ana"), 2, "host of p1 plus joined s1");
  assert.equal(points(db, "ben"), 2, "joined p1 plus host of s1");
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
  const levels = tacoLevelsForCircle(db, "c1");
  assert.deepEqual(levels.get("ben"), { level: 1, name: "Meat" });
  assert.deepEqual(levels.get("ana"), { level: 1, name: "Meat" });
  assert.equal(levels.has("cy"), false);
});
