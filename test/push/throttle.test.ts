import assert from "node:assert/strict";
import test from "node:test";
import { insertUser, openDb, upsertPushSub } from "../../src/db.js";
import { notifyUsers, type Notice } from "../../src/push/notify.js";
import type { PushPayload } from "../../src/app-kit/web-push.ts";
import { CAP_WINDOW_MS, COLLAPSE_MS, CRITICAL_KINDS, MAX_PUSH_PER_HOUR, createThrottle } from "../../src/push/throttle.js";

const T0 = 1_000_000_000_000;

test("critical kinds are never throttled or counted", () => {
  const throttle = createThrottle();
  for (const kind of CRITICAL_KINDS) {
    for (let i = 0; i < MAX_PUSH_PER_HOUR + 3; i += 1) assert.equal(throttle.check("u", kind, "r1", T0), "ok", kind);
  }
  assert.equal(throttle.check("u", "social", "r1", T0), "ok", "critical pushes did not use up the cap or the collapse");
});

test("a repeat for the same kind and ref collapses inside the window and passes at its edge", () => {
  const throttle = createThrottle();
  assert.equal(throttle.check("u", "plan", "p1", T0), "ok");
  assert.equal(throttle.check("u", "plan", "p1", T0 + COLLAPSE_MS - 1), "collapse");
  assert.equal(throttle.check("u", "plan", "p2", T0 + 1), "ok", "another ref is not collapsed");
  assert.equal(throttle.check("u", "social", "p1", T0 + 2), "ok", "another kind is not collapsed");
  assert.equal(throttle.check("v", "plan", "p1", T0 + 3), "ok", "another user is not collapsed");
  assert.equal(throttle.check("u", "plan", "p1", T0 + COLLAPSE_MS), "ok", "the window is over at exactly COLLAPSE_MS");
});

test("a collapsed push does not extend the window", () => {
  const throttle = createThrottle();
  throttle.check("u", "plan", "p1", T0);
  assert.equal(throttle.check("u", "plan", "p1", T0 + COLLAPSE_MS - 1), "collapse");
  assert.equal(throttle.check("u", "plan", "p1", T0 + COLLAPSE_MS), "ok");
});

test("at most MAX_PUSH_PER_HOUR non-critical pushes per rolling hour", () => {
  const throttle = createThrottle();
  for (let i = 0; i < MAX_PUSH_PER_HOUR; i += 1) assert.equal(throttle.check("u", "plan", `p${i}`, T0 + i), "ok");
  assert.equal(throttle.check("u", "plan", "extra", T0 + 100), "cap");
  assert.equal(throttle.check("other", "plan", "extra", T0 + 100), "ok", "the cap is per user");
  assert.equal(throttle.check("u", "removed", "extra", T0 + 100), "ok", "critical still passes at the cap");
});

test("the cap window rolls: the oldest push ages out one at a time", () => {
  const throttle = createThrottle();
  for (let i = 0; i < MAX_PUSH_PER_HOUR; i += 1) throttle.check("u", "plan", `p${i}`, T0 + i * 1000);
  assert.equal(throttle.check("u", "plan", "new", T0 + CAP_WINDOW_MS - 1), "cap");
  assert.equal(throttle.check("u", "plan", "new", T0 + CAP_WINDOW_MS), "ok", "the first one left the hour");
  assert.equal(throttle.check("u", "plan", "new2", T0 + CAP_WINDOW_MS + 1), "cap", "the second is still inside");
});

test("old users are pruned: a big batch an hour ago leaves nothing that blocks or is kept", () => {
  const throttle = createThrottle();
  for (let i = 0; i < 50; i += 1) throttle.check(`user-${i}`, "plan", "p", T0);
  // A check long after sees a fresh state for everyone, including a user who was at the cap.
  for (let i = 0; i < MAX_PUSH_PER_HOUR; i += 1) throttle.check("busy", "plan", `p${i}`, T0);
  assert.equal(throttle.check("busy", "plan", "x", T0 + 1), "cap");
  assert.equal(throttle.check("user-1", "plan", "p", T0 + CAP_WINDOW_MS + 5), "ok");
  assert.equal(throttle.check("busy", "plan", "x", T0 + CAP_WINDOW_MS + 6), "ok");
});

function notice(kind: string, refId: string, userId = "bea"): Notice {
  return { userId, title: "T", body: "B", kind, refId, tag: `${kind}:${refId}`, url: "/" };
}

function seed() {
  const db = openDb(":memory:");
  insertUser(db, { id: "bea", name: "Bea", token_hash: "h", buzz_token: "b", created_at: T0 });
  upsertPushSub(db, { id: "sub-bea", userId: "bea", endpoint: "https://push.example/bea", p256dh: "p", auth: "a", createdAt: T0 });
  const sent: PushPayload[] = [];
  const push = { async send(_sub: unknown, payload: PushPayload) { sent.push(payload); } };
  const alerts = () => (db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id = 'bea'").get() as { n: number }).n;
  return { db, push, sent, alerts };
}

test("notifyUsers keeps the Alerts row but sends no push for a collapsed repeat", async () => {
  const { db, push, sent, alerts } = seed();
  const now = T0 + 7 * CAP_WINDOW_MS;
  await notifyUsers(db, push, now, [notice("plan", "collapse-ref")]);
  await notifyUsers(db, push, now + 1000, [notice("plan", "collapse-ref")]);
  assert.equal(alerts(), 2, "both Alerts rows are stored");
  assert.equal(sent.length, 1, "only the first push is sent");
});

test("notifyUsers stops pushing at the hourly cap but a critical kind always goes through", async () => {
  const { db, push, sent, alerts } = seed();
  const now = T0 + 20 * CAP_WINDOW_MS;
  for (let i = 0; i < MAX_PUSH_PER_HOUR + 2; i += 1) await notifyUsers(db, push, now + i, [notice("plan", `cap-${i}`)]);
  assert.equal(sent.length, MAX_PUSH_PER_HOUR);
  await notifyUsers(db, push, now + 100, [notice("plan-change", "cap-0")]);
  await notifyUsers(db, push, now + 101, [notice("plan-change", "cap-0")]);
  assert.equal(sent.length, MAX_PUSH_PER_HOUR + 2, "critical pushes are never collapsed or capped");
  assert.equal(alerts(), MAX_PUSH_PER_HOUR + 4);
});

test("skipCollapse ignores the collapse window but the hourly cap still holds", () => {
  const throttle = createThrottle();
  assert.equal(throttle.check("u", "chat", "circle", T0), "ok");
  assert.equal(throttle.check("u", "chat", "circle", T0 + 1), "collapse");
  assert.equal(throttle.check("u", "chat", "circle", T0 + 2, true), "ok", "a chat batch push is not collapsed");
  for (let i = 0; i < MAX_PUSH_PER_HOUR; i += 1) throttle.check("v", "chat", `c${i}`, T0 + i, true);
  assert.equal(throttle.check("v", "chat", "extra", T0 + 100, true), "cap");
});

test("notifyUsers sends a break-through notice inside the collapse window and a collapse-skipping one too", async () => {
  const { db, push, sent } = seed();
  const now = T0 + 40 * CAP_WINDOW_MS;
  await notifyUsers(db, push, now, [notice("chat", "circle")]);
  await notifyUsers(db, push, now + 1000, [notice("chat", "circle")]);
  assert.equal(sent.length, 1, "a plain repeat is collapsed");
  await notifyUsers(db, push, now + 2000, [{ ...notice("chat", "circle"), breakThrough: true }]);
  await notifyUsers(db, push, now + 3000, [{ ...notice("chat", "circle"), skipCollapse: true }]);
  assert.equal(sent.length, 3);
});
