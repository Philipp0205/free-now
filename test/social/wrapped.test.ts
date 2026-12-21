import assert from "node:assert/strict";
import test from "node:test";
import type { DatabaseSync } from "node:sqlite";
import { openDb } from "../../src/db.js";
import { computeWrapped, parseWrappedYear } from "../../src/social/wrapped.js";
import { api, testEmail, withApp } from "../http.js";

const NOW = Date.parse("2026-12-08T12:00:00.000Z");
const at = (iso: string) => Date.parse(iso);

type Person = { token: string; user: { id: string; name: string } };

async function join(port: number, name: string, code?: string): Promise<Person> {
  return api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name, ...(code ? { code } : {}) }, status: 201 });
}

async function circle(port: number, owner: Person, name: string): Promise<{ id: string; inviteCode: string }> {
  return (await api(port, "POST", "/api/circles", { token: owner.token, body: { name }, status: 201 })).circle;
}

let seq = 0;
const nextId = (prefix: string) => `${prefix}-${(seq += 1)}`;

function plan(db: DatabaseSync, circleId: string, creator: string, forDate: string, yes: string[], other: Array<[string, string, number?]> = [], createdAt = "2026-09-01T10:00:00Z") {
  const id = nextId("plan");
  db.prepare("INSERT INTO plans (id, circle_id, creator_id, note, for_date, created_at) VALUES (?, ?, ?, 'x', ?, ?)").run(id, circleId, creator, forDate, at(createdAt));
  db.prepare("INSERT OR IGNORE INTO plan_circles (plan_id, circle_id, added_at) VALUES (?, ?, ?)").run(id, circleId, at(createdAt));
  const put = db.prepare("INSERT INTO plan_joins (plan_id, user_id, joined_at, reply, blocked) VALUES (?, ?, ?, ?, ?)");
  for (const user of yes) put.run(id, user, NOW, "coming", 0);
  for (const [user, reply, blocked] of other) put.run(id, user, NOW, reply, blocked ?? 0);
  return id;
}

function social(db: DatabaseSync, circleId: string, creator: string, createdAt: string, startsAt: string | null, joins: Array<[string, string]> = []) {
  const id = nextId("social");
  const created = at(createdAt);
  db.prepare(
    "INSERT INTO socials (id, circle_id, creator_id, created_at, expires_at, last_notified_at, starts_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
  ).run(id, circleId, creator, created, created + 3_600_000, created, startsAt ? at(startsAt) : null);
  const put = db.prepare("INSERT INTO social_joins (social_id, user_id, joined_at, reply) VALUES (?, ?, ?, ?)");
  for (const [user, reply] of joins) put.run(id, user, created, reply);
  return id;
}

function chatFor(db: DatabaseSync, circleId: string, kind: string, refId = ""): string {
  const id = nextId("chat");
  db.prepare("INSERT INTO chats (id, circle_id, kind, ref_id, created_at) VALUES (?, ?, ?, ?, ?)").run(id, circleId, kind, refId, NOW);
  return id;
}

function message(db: DatabaseSync, chatId: string, userId: string, kind: string, createdAt: string, deleted = false) {
  db.prepare("INSERT INTO messages (id, chat_id, user_id, body, kind, created_at, deleted_at) VALUES (?, ?, ?, 'hi', ?, ?, ?)").run(
    nextId("msg"), chatId, userId, kind, at(createdAt), deleted ? NOW : null,
  );
}

/** Alex and Bea share "friends", Alex and Cy share "uni". Dan is alone in "other". */
async function seed(ctx: { port: number; db: DatabaseSync }) {
  const { port, db } = ctx;
  const alex = await join(port, "Alex");
  const friends = await circle(port, alex, "friends");
  const uni = await circle(port, alex, "uni");
  const bea = await join(port, "Bea", friends.inviteCode);
  const cy = await join(port, "Cy", uni.inviteCode);
  const dan = await join(port, "Dan");
  const other = await circle(port, dan, "other");
  const [A, B, C, D] = [alex, bea, cy, dan].map((person) => person.user.id);
  db.prepare("UPDATE memberships SET joined_at = ? WHERE user_id = ? AND circle_id = ?").run(at("2026-03-05T10:00:00Z"), A, friends.id);
  db.prepare("UPDATE memberships SET joined_at = ? WHERE user_id = ? AND circle_id = ?").run(at("2025-12-31T23:00:00Z"), A, uni.id);

  plan(db, friends.id, B, "2026-09-12", [B, A, C]); // Sat, Alex in
  plan(db, friends.id, A, "2026-10-10", [A], [[B, "join"], [C, "maybe"]]); // Sat, Alex hosts, Bea has an old yes
  plan(db, uni.id, C, "2026-10-14", [C, A, D], [[B, "cant"]]); // Wed, Dan is not in a shared circle
  plan(db, friends.id, B, "2026-12-03", [B], [[A, "cant"]]); // Alex said no
  plan(db, friends.id, B, "2026-10-20", [B], [[A, "coming", 1]]); // Alex was removed
  plan(db, friends.id, B, "2026-08-01", [B, A]); // older than 90 days
  plan(db, friends.id, B, "2025-10-10", [B, A]); // another year

  social(db, friends.id, A, "2026-11-02T18:00:00Z", null, [[B, "coming"], [D, "coming"]]); // Mon, a press
  social(db, uni.id, A, "2026-11-20T10:00:00Z", "2026-11-21T19:00:00Z", [[C, "in"]]); // Sat, a press
  social(db, friends.id, B, "2026-11-10T09:00:00Z", null, [[B, "coming"], [A, "coming"]]); // Tue
  social(db, uni.id, C, "2026-11-11T09:00:00Z", null, [[A, "maybe"]]); // Alex only maybe

  const circleChat = chatFor(db, friends.id, "circle");
  const uniChat = chatFor(db, uni.id, "circle");
  const planChat = chatFor(db, friends.id, "plan", "some-plan");
  for (const kind of ["text", "text", "gif", "photo"]) message(db, circleChat, A, kind, "2026-11-01T10:00:00Z");
  message(db, uniChat, A, "text", "2026-11-02T10:00:00Z");
  message(db, circleChat, A, "system", "2026-11-03T10:00:00Z");
  message(db, circleChat, A, "poll", "2026-11-03T10:00:00Z");
  message(db, circleChat, A, "text", "2026-11-03T10:00:00Z", true);
  message(db, circleChat, A, "text", "2025-11-03T10:00:00Z");
  message(db, planChat, A, "text", "2026-11-03T10:00:00Z");
  message(db, circleChat, B, "text", "2026-11-04T10:00:00Z");
  message(db, circleChat, B, "text", "2026-11-04T11:00:00Z");
  return { alex, bea, cy, dan, A, B, C, D, friends, uni };
}

const get = (port: number, token: string, query = "?year=2026") => api(port, "GET", `/api/me/wrapped${query}`, { token, status: 200 });

test("Wrapped counts a known year for one user", async () => {
  await withApp(async (ctx) => {
    ctx.at(NOW);
    const { alex, B, C, friends, uni } = await seed(ctx);
    const data = await get(ctx.port, alex.token);
    assert.deepEqual(data, {
      year: 2026,
      eventsSince: "2026-09-09",
      plansJoined: 3,
      plansHosted: 1,
      freeNowPresses: 2,
      messagesSent: 5,
      topBuddies: [
        { id: B, name: "Bea", shared: 4 },
        { id: C, name: "Cy", shared: 3 },
      ],
      circleAwards: [
        {
          circleId: friends.id, circleName: "friends", activity: 4,
          topHost: { id: B, name: "Bea", count: 3, isMe: false },
          topJoiner: { id: B, name: "Bea", count: 4, isMe: false },
        },
        {
          circleId: uni.id, circleName: "uni", activity: 1,
          topHost: { id: C, name: "Cy", count: 1, isMe: false },
          topJoiner: { id: C, name: "Cy", count: 1, isMe: false },
        },
      ],
      busiestMonth: { month: 11, count: 3 },
      busiestWeekday: { weekday: 6, count: 3 },
      favouriteCategory: null,
      circles: 2,
      circlesJoined: 1,
    });
  }, { now: "controllable" });
});

test("Wrapped never names people outside the user's circles, and never shows other users' numbers", async () => {
  await withApp(async (ctx) => {
    ctx.at(NOW);
    const { alex, bea, dan, D } = await seed(ctx);
    assert.ok(!JSON.stringify(await get(ctx.port, alex.token)).includes(D), "Dan is in no shared circle");
    const outsider = await get(ctx.port, dan.token);
    assert.equal(outsider.plansJoined, 0);
    assert.equal(outsider.plansHosted, 0);
    assert.equal(outsider.freeNowPresses, 0);
    assert.equal(outsider.messagesSent, 0);
    assert.deepEqual(outsider.topBuddies, []);
    assert.equal(outsider.circles, 1);
    const friend = await get(ctx.port, bea.token);
    assert.equal(friend.messagesSent, 2);
    assert.equal(friend.freeNowPresses, 1);
    assert.ok(friend.topBuddies.every((buddy: { id: string }) => buddy.id !== D));
    assert.ok(friend.topBuddies.every((buddy: { name: string }) => buddy.name !== "Bea"), "never their own buddy");
  }, { now: "controllable" });
});

test("Wrapped only counts visible events and messages in current circles, and finds the favourite category", async () => {
  await withApp(async (ctx) => {
    ctx.at(NOW);
    const { alex, bea, A, B, friends, uni } = await seed(ctx);
    const hidden = plan(ctx.db, friends.id, B, "2026-11-25", [], [], "2026-11-01T10:00:00Z");
    const invite = ctx.db.prepare("INSERT INTO event_invitees (kind, event_id, user_id) VALUES ('plan', ?, ?)");
    invite.run(hidden, B);
    ctx.db.prepare("INSERT INTO plan_joins (plan_id, user_id, joined_at, reply) VALUES (?, ?, ?, 'coming')").run(hidden, A, NOW);
    const joined = plan(ctx.db, friends.id, B, "2026-11-26", [A], [], "2026-11-01T10:00:00Z");
    ctx.db.prepare("UPDATE plans SET category = 'coffee' WHERE id = ?").run(joined);
    const hosted = plan(ctx.db, friends.id, A, "2026-11-27", [], [], "2026-11-01T10:00:00Z");
    ctx.db.prepare("UPDATE plans SET category = 'coffee' WHERE id = ?").run(hosted);
    const future = plan(ctx.db, friends.id, A, "2026-12-30", [], [], "2026-11-01T10:00:00Z");
    ctx.db.prepare("UPDATE plans SET category = 'party' WHERE id = ?").run(future);
    const before = await get(ctx.port, alex.token);
    assert.deepEqual(before.favouriteCategory, { category: "coffee", count: 2 });
    assert.equal(before.plansHosted, 2, "future plans do not count");
    assert.equal(before.circleAwards.find((item: { circleId: string }) => item.circleId === friends.id).activity, 6, "uninvited private plans do not affect awards");
    ctx.db.prepare("DELETE FROM memberships WHERE circle_id = ? AND user_id = ?").run(uni.id, A);
    const after = await get(ctx.port, alex.token);
    assert.equal(after.messagesSent, 4, "messages in a former circle are excluded");
    assert.equal(after.plansJoined, before.plansJoined - 1);
    assert.ok(after.topBuddies.every((buddy: { id: string }) => buddy.id === bea.user.id));
  }, { now: "controllable" });
});

test("another year has no events, and a year is its own window", async () => {
  await withApp(async (ctx) => {
    ctx.at(NOW);
    const { alex } = await seed(ctx);
    const empty = await get(ctx.port, alex.token, "?year=2024");
    assert.deepEqual(
      [empty.plansJoined, empty.plansHosted, empty.freeNowPresses, empty.messagesSent, empty.circlesJoined],
      [0, 0, 0, 0, 0],
    );
    assert.deepEqual(empty.topBuddies, []);
    assert.deepEqual(empty.circleAwards, []);
    assert.equal(empty.busiestMonth, null);
    assert.equal(empty.busiestWeekday, null);
    assert.equal(empty.circles, 2);
    const last = await get(ctx.port, alex.token, "?year=2025");
    assert.equal(last.messagesSent, 1);
    assert.equal(last.circlesJoined, 1);
    assert.equal(last.plansJoined, 0);
  }, { now: "controllable" });
});

test("Wrapped needs a sign in and a sane year", async () => {
  await withApp(async (ctx) => {
    ctx.at(NOW);
    const alex = await join(ctx.port, "Alex");
    assert.equal((await api(ctx, "GET", "/api/me/wrapped?year=2026")).status, 401);
    for (const bad of ["2023", "2027", "abc", "2026.5", "", "20260"]) {
      await api(ctx.port, "GET", `/api/me/wrapped?year=${bad}`, { token: alex.token, status: 400 });
    }
    const fallback = await api(ctx.port, "GET", "/api/me/wrapped", { token: alex.token, status: 200 });
    assert.equal(fallback.year, 2026);
    assert.equal(fallback.plansJoined, 0);
  }, { now: "controllable" });
});

test("computeWrapped works on a plain database, with ties and a time zone", () => {
  const db = openDb(":memory:");
  const user = (id: string, name: string) => db.prepare("INSERT INTO users (id, name, buzz_token, token_hash, created_at) VALUES (?, ?, ?, ?, 0)").run(id, name, id, id);
  assert.equal(parseWrappedYear(null, "2026-12-08"), 2026);
  assert.equal(parseWrappedYear("2024", "2026-12-08"), 2024);
  assert.throws(() => parseWrappedYear("2025x", "2026-12-08"));
  try {
    user("u1", "Me");
    user("u2", "Zed");
    user("u3", "Amy");
    db.prepare("INSERT INTO circles (id, name, invite_code, created_by, created_at) VALUES ('c1', 'c', 'CODE', 'u1', 0)").run();
    for (const id of ["u1", "u2", "u3"]) db.prepare("INSERT INTO memberships (user_id, circle_id, joined_at) VALUES (?, 'c1', 0)").run(id);
    // 23:30 UTC on a Sunday is already Monday in Berlin.
    social(db, "c1", "u1", "2026-11-01T23:30:00Z", null, [["u2", "coming"], ["u3", "coming"]]);
    const data = computeWrapped(db, "u1", 2026, NOW, "Europe/Berlin");
    assert.deepEqual(data.topBuddies.map((buddy) => buddy.name), ["Amy", "Zed"], "a tie goes to the name");
    assert.deepEqual(data.busiestWeekday, { weekday: 1, count: 1 });
    assert.deepEqual(data.busiestMonth, { month: 11, count: 1 });
  } finally {
    db.close();
  }
});

/** A plain database with users (id, name) and circles (id, name, member ids). */
function awardsDb(users: Array<[string, string]>, circles: Array<[string, string, string[]]>) {
  const db = openDb(":memory:");
  for (const [id, name] of users) db.prepare("INSERT INTO users (id, name, buzz_token, token_hash, created_at) VALUES (?, ?, ?, ?, 0)").run(id, name, id, id);
  for (const [id, name, members] of circles) {
    db.prepare("INSERT INTO circles (id, name, invite_code, created_by, created_at) VALUES (?, ?, ?, 'me', 0)").run(id, name, `CODE-${id}`);
    for (const user of members) db.prepare("INSERT INTO memberships (user_id, circle_id, joined_at) VALUES (?, ?, 0)").run(user, id);
  }
  return db;
}

const awards = (db: DatabaseSync, user = "me") => computeWrapped(db, user, 2026, NOW, "UTC").circleAwards;
const winner = (id: string, name: string, count: number, isMe = false) => ({ id, name, count, isMe });

test("awards: a leaver never wins, other people's circles are left out, a linked plan counts in each circle", () => {
  const db = awardsDb(
    [["me", "Me"], ["bea", "Bea"], ["cy", "Cy"], ["gone", "Gone"]],
    [["c1", "friends", ["me", "bea", "cy"]], ["c2", "solo", ["bea", "cy"]], ["c3", "club", ["me", "bea"]]],
  );
  try {
    for (const date of ["2026-10-01", "2026-10-02", "2026-10-03"]) plan(db, "c1", "gone", date, ["cy", "gone"]); // the leaver hosts 3
    for (const date of ["2026-10-04", "2026-10-05"]) plan(db, "c1", "bea", date, ["cy"]);
    plan(db, "c1", "me", "2026-10-06", []);
    plan(db, "c2", "bea", "2026-10-07", ["cy"]); // the viewer is not in solo
    const shared = plan(db, "c3", "bea", "2026-10-08", []);
    db.prepare("INSERT INTO plan_circles (plan_id, circle_id, added_at) VALUES (?, 'c1', 0)").run(shared);
    plan(db, "c3", "me", "2026-10-09", []);
    plan(db, "c3", "me", "2026-10-10", []);
    plan(db, "c1", "bea", "2026-08-01", ["cy"]); // before the window
    assert.deepEqual(awards(db), [
      { circleId: "c1", circleName: "friends", activity: 7, topHost: winner("bea", "Bea", 3), topJoiner: winner("cy", "Cy", 5) },
      { circleId: "c3", circleName: "club", activity: 3, topHost: winner("me", "Me", 2, true), topJoiner: winner("me", "Me", 2, true) },
    ]);
    assert.deepEqual(awards(db, "gone"), [], "someone in no circle has no awards");
    assert.ok(!JSON.stringify(awards(db)).includes("solo"));
  } finally {
    db.close();
  }
});

test("awards: the three busiest circles, ties by name, and empty circles are left out", () => {
  const db = awardsDb(
    [["me", "Me"]],
    [["a", "gamma", ["me"]], ["b", "alpha", ["me"]], ["c", "beta", ["me"]], ["d", "delta", ["me"]], ["e", "quiet", ["me"]]],
  );
  try {
    assert.deepEqual(awards(db), [], "no plans, no awards");
    const plans: Array<[string, number]> = [["a", 2], ["b", 2], ["c", 2], ["d", 3]];
    for (const [circleId, n] of plans) for (let i = 1; i <= n; i += 1) plan(db, circleId, "me", `2026-10-0${i}`, []);
    assert.deepEqual(awards(db).map((row) => [row.circleName, row.activity]), [["delta", 3], ["alpha", 2], ["beta", 2]]);
  } finally {
    db.close();
  }
});

test("awards: a tie goes to who reached the count first, then to the name without case, then the id", () => {
  const db = awardsDb(
    [["me", "Me"], ["z", "Zed"], ["b", "Bob"], ["a", "adam"], ["gone", "Gone"]],
    [["h", "H", ["me", "z", "b"]], ["j", "J", ["me", "z", "b"]], ["n", "N", ["me", "b", "a"]]],
  );
  try {
    plan(db, "h", "z", "2026-10-01", [], [], "2026-09-02T10:00:00Z");
    plan(db, "h", "b", "2026-10-02", [], [], "2026-09-03T10:00:00Z");
    const [q1, q2] = [plan(db, "j", "gone", "2026-10-03", ["z", "b"]), plan(db, "j", "gone", "2026-10-04", ["z", "b"])];
    const joinedAt = db.prepare("UPDATE plan_joins SET joined_at = ? WHERE plan_id = ? AND user_id = ?");
    for (const [planId, user, time] of [[q1, "z", 1000], [q2, "z", 2000], [q1, "b", 500], [q2, "b", 3000]] as const) joinedAt.run(time, planId, user);
    const r1 = plan(db, "n", "gone", "2026-10-05", ["b", "a"]);
    for (const user of ["b", "a"]) joinedAt.run(100, r1, user);
    assert.deepEqual(awards(db), [
      { circleId: "h", circleName: "H", activity: 2, topHost: winner("z", "Zed", 1), topJoiner: winner("z", "Zed", 1) },
      { circleId: "j", circleName: "J", activity: 2, topHost: null, topJoiner: winner("z", "Zed", 2) },
      { circleId: "n", circleName: "N", activity: 1, topHost: null, topJoiner: winner("a", "adam", 1) },
    ]);
  } finally {
    db.close();
  }
});
