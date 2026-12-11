import assert from "node:assert/strict";
import test from "node:test";
import type { DatabaseSync } from "node:sqlite";
import { openDb } from "../../src/db.js";
import { circleHeat, heatStatus, heatWeight } from "../../src/social/circle-heat.js";
import { HEAT_LEVELS } from "../../src/social/taco-rules.js";
import { START, api, testEmail, withApp } from "../http.js";

const NOW = Date.parse("2026-06-10T12:00:00.000Z");
const TODAY = "2026-06-10";
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const LONG_AGO = NOW - 40 * DAY;

function setup() {
  const db = openDb(":memory:");
  for (const id of ["ana", "ben", "cy"]) {
    db.prepare("INSERT INTO users (id, name, token_hash, buzz_token, created_at) VALUES (?, ?, ?, ?, ?)").run(id, id === "ana" ? "Ana Maria" : id, `h-${id}`, `b-${id}`, NOW);
  }
  db.prepare("INSERT INTO circles (id, name, invite_code, created_by, created_at) VALUES ('c1', 'friends', 'CODE1', 'ana', ?)").run(NOW);
  db.prepare("INSERT INTO circles (id, name, invite_code, created_by, created_at) VALUES ('c2', 'other', 'CODE2', 'ana', ?)").run(NOW);
  for (const id of ["ana", "ben", "cy"]) db.prepare("INSERT INTO memberships (user_id, circle_id, joined_at) VALUES (?, 'c1', ?)").run(id, NOW);
  return db;
}

/** A social made long ago that started at `startsAt`, with the guests in. */
function meetup(db: DatabaseSync, id: string, startsAt: number, guests: string[] = ["ben"], circle = "c1", createdAt = LONG_AGO) {
  db.prepare("INSERT INTO socials (id, circle_id, creator_id, created_at, expires_at, last_notified_at, starts_at, note) VALUES (?, ?, 'ana', ?, ?, ?, ?, 'x')").run(id, circle, createdAt, startsAt + DAY, createdAt, startsAt);
  for (const guest of guests) db.prepare("INSERT INTO social_joins (social_id, user_id, joined_at, reply) VALUES (?, ?, ?, 'join')").run(id, guest, createdAt);
}

/** A plan that is still to come, made at `createdAt`. */
function plan(db: DatabaseSync, id: string, createdAt = NOW) {
  db.prepare("INSERT INTO plans (id, circle_id, creator_id, note, for_date, created_at) VALUES (?, 'c1', 'ana', 'x', '2026-06-30', ?)").run(id, createdAt);
}

function chats(db: DatabaseSync, count: number, at: number, kind = "text", circle = "c1") {
  db.prepare("INSERT OR IGNORE INTO chats (id, circle_id, kind, ref_id, title, created_at) VALUES (?, ?, 'circle', '', 'Circle chat', ?)").run(`chat-${circle}`, circle, NOW);
  const insert = db.prepare("INSERT INTO messages (id, chat_id, user_id, body, kind, created_at) VALUES (?, ?, 'ben', 'hi', ?, ?)");
  for (let i = 0; i < count; i += 1) insert.run(`m-${circle}-${kind}-${at}-${i}`, `chat-${circle}`, kind, at);
}

const score = (db: DatabaseSync, circle = "c1", now = NOW) => circleHeat(db, circle, now, TODAY).score;

test("a meetup that happened is worth 10 and outweighs several plans", () => {
  const db = setup();
  meetup(db, "s1", NOW);
  assert.equal(score(db), 10);
  const plans = setup();
  for (let i = 0; i < 3; i += 1) plan(plans, `p${i}`);
  assert.equal(score(plans), 9, "three new plans are worth less than one meetup");
});

test("a meetup needs two people in: a lone host, a maybe and a blocked guest do not count", () => {
  const db = setup();
  meetup(db, "alone", NOW, []);
  meetup(db, "maybe", NOW, []);
  db.prepare("INSERT INTO social_joins (social_id, user_id, joined_at, reply) VALUES ('maybe', 'ben', ?, 'maybe')").run(NOW);
  meetup(db, "blocked", NOW, []);
  db.prepare("INSERT INTO social_joins (social_id, user_id, joined_at, reply, blocked) VALUES ('blocked', 'ben', ?, 'join', 1)").run(NOW);
  assert.equal(score(db), 0);
});

test("a meetup still to come earns only the plan points; a plan for today has happened", () => {
  const db = setup();
  meetup(db, "later", NOW + 3 * HOUR, ["ben"], "c1", NOW);
  assert.equal(score(db), 3);
  const today = setup();
  today.prepare("INSERT INTO plans (id, circle_id, creator_id, note, for_date, created_at) VALUES ('p', 'c1', 'ana', 'x', ?, ?)").run(TODAY, LONG_AGO);
  today.prepare("INSERT INTO plan_joins (plan_id, user_id, joined_at, reply) VALUES ('p', 'ben', ?, 'coming')").run(LONG_AGO);
  assert.equal(score(today), 10, "plan day reached, two people in");
});

test("someone arriving with live location adds 5", () => {
  const db = setup();
  meetup(db, "s1", NOW);
  db.prepare("INSERT INTO event_live (kind, event_id, user_id, updated_at, arrived_at) VALUES ('social', 's1', 'ben', ?, ?)").run(NOW, NOW);
  assert.equal(score(db), 15);
});

test("a plan shared into the circle counts there, and nothing counts in another circle", () => {
  const db = setup();
  db.prepare("INSERT INTO plans (id, circle_id, creator_id, note, for_date, created_at) VALUES ('p', 'c2', 'ana', 'x', '2026-06-30', ?)").run(NOW);
  db.prepare("INSERT INTO plan_circles (plan_id, circle_id, added_at) VALUES ('p', 'c1', ?)").run(NOW);
  assert.equal(score(db, "c1"), 3);
  assert.equal(score(db, "c2"), 3);
  meetup(db, "s1", NOW, ["ben"], "c2");
  assert.equal(score(db, "c1"), 3, "a meetup in c2 does not warm c1");
});

test("poll answers are worth 1 each, from availability polls and chat polls", () => {
  const db = setup();
  db.prepare("INSERT INTO availability_polls (id, circle_id, creator_id, title, created_at) VALUES ('ap', 'c1', 'ana', 't', ?)").run(NOW);
  db.prepare("INSERT INTO availability_poll_options (id, poll_id, for_date, position) VALUES (1, 'ap', '2026-06-20', 0)").run();
  for (const id of ["ana", "ben"]) db.prepare("INSERT INTO availability_poll_votes (option_id, user_id, created_at) VALUES (1, ?, ?)").run(id, NOW);
  chats(db, 1, LONG_AGO, "poll");
  db.prepare("INSERT INTO poll_votes (message_id, user_id, choice, created_at) VALUES (?, 'cy', 0, ?)").run(`m-c1-poll-${LONG_AGO}-0`, NOW);
  assert.equal(score(db), 3);
});

test("chat is 0.2 per normal message, capped at 10, and skips deleted, system, taco and DM messages", () => {
  const db = setup();
  chats(db, 10, NOW);
  assert.equal(score(db), 2);
  chats(db, 100, NOW - 1000);
  assert.equal(score(db), 10, "the cap");
  chats(db, 500, NOW - 2000);
  assert.equal(score(db), 10, "still the cap");
  const quiet = setup();
  chats(quiet, 20, NOW, "system");
  chats(quiet, 20, NOW, "taco");
  quiet.prepare("INSERT INTO chats (id, circle_id, kind, ref_id, title, created_at) VALUES ('dm1', 'c1', 'dm', 'ben:cy', '', ?)").run(NOW);
  quiet.prepare("INSERT INTO messages (id, chat_id, user_id, body, kind, created_at) VALUES ('d1', 'dm1', 'ben', 'psst', 'text', ?)").run(NOW);
  chats(quiet, 5, NOW, "text");
  quiet.prepare("UPDATE messages SET deleted_at = ? WHERE kind = 'text'").run(NOW);
  assert.equal(score(quiet), 0);
});

test("decay: the same meetup scores less when it is older, 0.5 at 14 days, and 0 after the window", () => {
  assert.equal(heatWeight(NOW, NOW), 1);
  assert.equal(heatWeight(NOW - 7 * DAY, NOW), 0.75);
  assert.equal(heatWeight(NOW - 14 * DAY, NOW), 0.5);
  assert.equal(heatWeight(NOW - 15 * DAY, NOW), 0);
  const scoreAt = (daysAgo: number) => {
    const db = setup();
    meetup(db, "s1", NOW - daysAgo * DAY);
    return score(db);
  };
  assert.deepEqual([scoreAt(0), scoreAt(7), scoreAt(14), scoreAt(15)], [10, 8, 5, 0]);
});

test("heat levels: every threshold and the step below it, with the next step", () => {
  const expected = [[0, 0, "Tortilla"], [4, 0, "Tortilla"], [5, 1, "Mild"], [14, 1, "Mild"], [15, 2, "Medium"], [29, 2, "Medium"], [30, 3, "Spicy"], [49, 3, "Spicy"], [50, 4, "Hot"], [79, 4, "Hot"], [80, 5, "Fuego"], [119, 5, "Fuego"], [120, 6, "Volcán"], [900, 6, "Volcán"]] as const;
  for (const [points, level, name] of expected) assert.deepEqual([heatStatus(points).level, heatStatus(points).name], [level, name], `${points}`);
  assert.deepEqual(HEAT_LEVELS.map((l) => l.at), [0, 5, 15, 30, 50, 80, 120]);
  assert.deepEqual(heatStatus(12), { score: 12, level: 1, name: "Mild", next: { name: "Medium", at: 15 }, toNext: 3 });
  assert.deepEqual(heatStatus(200).next, null);
  assert.equal(heatStatus(200).toNext, 0);
});

test("the week counts, the last meetup and the praise name only the host's first name", () => {
  const db = setup();
  meetup(db, "old", NOW - 9 * DAY, ["ben"]);
  meetup(db, "big", NOW - 2 * DAY, ["ben", "cy"]);
  plan(db, "p1", NOW - DAY);
  plan(db, "p2", NOW - 10 * DAY);
  const heat = circleHeat(db, "c1", NOW, TODAY);
  assert.equal(heat.meetupsThisWeek, 1);
  assert.equal(heat.plansThisWeek, 1);
  assert.equal(heat.lastMeetupAt, NOW - 2 * DAY);
  assert.deepEqual(heat.praise, { name: "Ana", at: NOW - 2 * DAY });
  const small = setup();
  meetup(small, "s", NOW - DAY, ["ben"]);
  assert.equal(circleHeat(small, "c1", NOW, TODAY).praise, null, "needs 3 people in");
  const none = circleHeat(setup(), "c1", NOW, TODAY);
  assert.deepEqual([none.lastMeetupAt, none.praise, none.score, none.name], [null, null, 0, "Tortilla"]);
});

test("tummy: only the last 3 days feed it, meetups most, plans and polls less, chat a little, capped at 100", () => {
  const tummy = (db: DatabaseSync) => circleHeat(db, "c1", NOW, TODAY).tummy;
  assert.equal(tummy(setup()), 0);
  const fresh = setup();
  meetup(fresh, "s", NOW);
  assert.equal(tummy(fresh), 40);
  const old = setup();
  meetup(old, "s", NOW - 4 * DAY);
  assert.equal(tummy(old), 0, "a meetup 4 days ago no longer feeds it, though it still warms the heat");
  assert.ok(circleHeat(old, "c1", NOW, TODAY).score > 0);
  const plans = setup();
  plan(plans, "p");
  assert.equal(tummy(plans), 15);
  const snack = setup();
  chats(snack, 100, NOW);
  assert.equal(tummy(snack), 10, "chat is capped");
  const feast = setup();
  for (let i = 0; i < 4; i += 1) meetup(feast, `s${i}`, NOW);
  assert.equal(tummy(feast), 100);
});

test("the rules ride along for the You screen", () => {
  const rules = circleHeat(setup(), "c1", NOW, TODAY).rules;
  assert.equal(rules.windowDays, 14);
  assert.deepEqual(rules.points, { meetup: 10, arrived: 5, plan: 3, poll: 1, chat: 0.2, chatCap: 10 });
  assert.equal(rules.levels.length, 7);
});

test("GET /api/me puts heat on the circle, with no per-person fields and no member level", async () => {
  await withApp(async ({ port, db }) => {
    const ana = await api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name: "Ana" }, status: 201 });
    const created = await api(port, "POST", "/api/circles", { token: ana.token, body: { name: "friends" }, status: 201 });
    const ben = await api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name: "Ben", code: created.circle.inviteCode }, status: 201 });
    const cy = await api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name: "Cy", code: created.circle.inviteCode }, status: 201 });
    const at = START - 3 * HOUR;
    db.prepare("INSERT INTO socials (id, circle_id, creator_id, created_at, expires_at, last_notified_at, starts_at, note) VALUES ('s1', ?, ?, ?, ?, ?, ?, 'Taco night')").run(created.circle.id, ana.user.id, at - DAY, START + DAY, at, at);
    for (const guest of [ben, cy]) db.prepare("INSERT INTO social_joins (social_id, user_id, joined_at, reply) VALUES ('s1', ?, ?, 'join')").run(guest.user.id, at);

    const me = await api(port, "GET", "/api/me", { token: ben.token, status: 200 });
    const heat = me.circle.heat;
    assert.deepEqual(Object.keys(heat).sort(), ["lastMeetupAt", "level", "meetupsThisWeek", "name", "next", "plansThisWeek", "pollsThisWeek", "praise", "rules", "score", "toNext", "tummy"].sort());
    assert.equal(heat.score, 13, "the meetup (10) plus the plan made a day before (3)");
    assert.equal(heat.tummy, 51, "a meetup 3 hours ago (39) plus a plan from a day ago (12)");
    assert.deepEqual(heat.praise, { name: "Ana", at });
    const text = JSON.stringify(heat);
    for (const person of [ana, ben, cy]) assert.equal(text.includes(person.user.id), false, "no user id in the heat");
    assert.equal(text.includes("Ben") || text.includes("Cy"), false, "only the praised host is named");
    for (const member of me.circle.members) assert.equal("taco" in member, false, "no member level");
    assert.equal(me.taco.points >= 0, true, "the viewer's own taco stays");
  });
});
