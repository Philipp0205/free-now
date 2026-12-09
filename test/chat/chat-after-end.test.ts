import assert from "node:assert/strict";
import test from "node:test";
import { api, START, testEmail, withApp } from "../http.js";

const HOUR = 3_600_000;

async function pair(port: number) {
  const alex = await api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name: "Alex" }, status: 201 });
  const created = await api(port, "POST", "/api/circles", { token: alex.token, body: { name: "friends" }, status: 201 });
  const ada = await api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name: "Ada", code: created.circle.inviteCode }, status: 201 });
  return { alex, ada };
}

const planToday = async (port: number, token: string, note = "Dinner") =>
  (await api(port, "POST", "/api/plans", { token, body: { note, date: "2026-06-01" }, status: 201 })).plan.id as string;

const say = (port: number, token: string, kind: "plans" | "socials", id: string, status: number) =>
  api(port, "POST", `/api/${kind}/${id}/chat`, { token, body: { text: "still here" }, status });

test("a plan whose end time passed keeps a writable chat", async () => {
  await withApp(async ({ port, db }) => {
    const { alex, ada } = await pair(port);
    const id = await planToday(port, alex.token);
    db.prepare("UPDATE plans SET at_time = '10:00', ends_at = ? WHERE id = ?").run(START - HOUR, id);
    const sent = await say(port, ada.token, "plans", id, 201);
    assert.equal(sent.chat.closed, false);
    assert.equal(sent.chat.messages.at(-1).text, "still here");
  });
});

test("a plan the host ended after it started keeps a writable chat", async () => {
  await withApp(async ({ port, db }) => {
    const { alex, ada } = await pair(port);
    const id = await planToday(port, alex.token);
    db.prepare("UPDATE plans SET at_time = '10:00' WHERE id = ?").run(id);
    await api(port, "DELETE", `/api/plans/${id}`, { token: alex.token, status: 204 });
    const sent = await say(port, ada.token, "plans", id, 201);
    assert.equal(sent.chat.closed, false);
  });
});

test("a social whose time ran out keeps a writable chat, even when closed_at was already stored", async () => {
  await withApp(async ({ port, db }) => {
    const { alex, ada } = await pair(port);
    const id = (await api(port, "POST", "/api/socials", { token: alex.token, body: { note: "Coffee" }, status: 201 })).social.id as string;
    await say(port, alex.token, "socials", id, 201);
    db.prepare("UPDATE socials SET expires_at = ? WHERE id = ?").run(START - HOUR, id);
    db.prepare("UPDATE chats SET closed_at = ? WHERE ref_id = ?").run(START - HOUR, id);
    const read = await api(port, "GET", `/api/socials/${id}/chat`, { token: ada.token, status: 200 });
    assert.equal(read.chat.closed, false);
    const sent = await say(port, ada.token, "socials", id, 201);
    assert.equal(sent.chat.closed, false);
  });
});

test("a cancelled event keeps its chat closed", async () => {
  await withApp(async ({ port }) => {
    const { alex, ada } = await pair(port);
    const id = (await api(port, "POST", "/api/plans", { token: alex.token, body: { note: "Dinner" }, status: 201 })).plan.id as string;
    await api(port, "DELETE", `/api/plans/${id}`, { token: alex.token, status: 204 });
    const denied = await say(port, ada.token, "plans", id, 403);
    assert.equal(denied.error, "This chat is closed.");
    const read = await api(port, "GET", `/api/plans/${id}/chat`, { token: ada.token, status: 200 });
    assert.equal(read.chat.closed, true);
  });
});

test("GET /api/plans and /api/socials list events that ended in the last 48h, newest end first, and drop older and cancelled ones", async () => {
  await withApp(async ({ port, db }) => {
    const { alex } = await pair(port);
    const plan = async (note: string, date: string, startsAt: string, endsAt: number) => {
      const id = await planToday(port, alex.token, note);
      db.prepare("UPDATE plans SET for_date = ?, at_time = ?, ends_at = ? WHERE id = ?").run(date, startsAt, endsAt, id);
      return id;
    };
    const recent = await plan("Recent", "2026-06-01", "10:00", START - HOUR);
    const earlier = await plan("Earlier", "2026-05-31", "10:00", START - 20 * HOUR);
    const old = await plan("Old", "2026-05-28", "10:00", START - 72 * HOUR);
    const cancelled = await planToday(port, alex.token, "Cancelled");
    db.prepare("UPDATE plans SET at_time = '20:00' WHERE id = ?").run(cancelled);
    await api(port, "DELETE", `/api/plans/${cancelled}`, { token: alex.token, status: 204 });
    const live = await planToday(port, alex.token, "Live");

    const plans = await api(port, "GET", "/api/plans", { token: alex.token, status: 200 });
    assert.deepEqual(plans.recentlyEnded.map((row: { id: string }) => row.id), [recent, earlier]);
    assert.ok(!plans.plans.some((row: { id: string }) => [recent, earlier, old, cancelled].includes(row.id)));
    assert.ok(plans.plans.some((row: { id: string }) => row.id === live));
    const all = await api(port, "GET", "/api/plans?all=1", { token: alex.token, status: 200 });
    assert.deepEqual(all.recentlyEnded.map((row: { id: string }) => row.id), [recent, earlier]);

    const social = async (note: string, expiresAt: number) => {
      const id = (await api(port, "POST", "/api/socials", { token: alex.token, body: { note }, status: 201 })).social.id as string;
      db.prepare("UPDATE socials SET expires_at = ? WHERE id = ?").run(expiresAt, id);
      return id;
    };
    const fresh = await social("Fresh", START - 2 * HOUR);
    const stale = await social("Stale", START - 49 * HOUR);
    const socials = await api(port, "GET", "/api/socials", { token: alex.token, status: 200 });
    assert.deepEqual(socials.recentlyEnded.map((row: { id: string }) => row.id), [fresh]);
    assert.ok(![fresh, stale].some((id) => socials.socials.some((row: { id: string }) => row.id === id)));
  });
});
