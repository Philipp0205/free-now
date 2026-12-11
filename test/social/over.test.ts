import assert from "node:assert/strict";
import test from "node:test";
import { isPlanCancelled, isPlanOver, isSocialCancelled, isSocialOver } from "../../src/social/over.js";
import { api, START, testEmail, withApp } from "../http.js";

const DAY = 86_400_000;
const NOON = Date.parse("2026-06-02T12:00:00.000Z");
const plan = { for_date: "2026-06-02", ends_on: null, at_time: null, ends_at: null, ended_at: null };

test("a plan is over when ended, past its last day, or past its end time", () => {
  assert.equal(isPlanOver(plan, NOON, "UTC"), false, "today, no end");
  assert.equal(isPlanOver({ ...plan, ended_at: NOON - 1 }, NOON, "UTC"), true, "host ended it");
  assert.equal(isPlanOver({ ...plan, for_date: "2026-06-01" }, NOON, "UTC"), true, "yesterday");
  assert.equal(isPlanOver({ ...plan, for_date: "2026-06-01", ends_on: "2026-06-03" }, NOON, "UTC"), false, "middle day of a multi-day plan");
  assert.equal(isPlanOver({ ...plan, for_date: "2026-06-01", ends_on: "2026-06-01" }, NOON, "UTC"), true, "its last day was yesterday");
  assert.equal(isPlanOver({ ...plan, at_time: "10:00", ends_at: NOON + 1 }, NOON, "UTC"), false, "end time ahead");
  assert.equal(isPlanOver({ ...plan, at_time: "10:00", ends_at: NOON }, NOON, "UTC"), true, "past its end time");
});

test("the app timezone decides which day a plan is on", () => {
  // 23:30 UTC on 2 Jun is 01:30 on 3 Jun in Berlin, so a 2 Jun plan is over there and not in UTC.
  const lateUtc = Date.parse("2026-06-02T23:30:00.000Z");
  assert.equal(isPlanOver(plan, lateUtc, "UTC"), false);
  assert.equal(isPlanOver(plan, lateUtc, "Europe/Berlin"), true);
});

test("a plan ended before its start is cancelled, after it happened", () => {
  const timed = { ...plan, at_time: "19:00" };
  const start = Date.parse("2026-06-02T19:00:00.000Z");
  assert.equal(isPlanCancelled(timed, "UTC"), false, "not ended");
  assert.equal(isPlanCancelled({ ...timed, ended_at: start - 1 }, "UTC"), true, "ended before 19:00");
  assert.equal(isPlanCancelled({ ...timed, ended_at: start }, "UTC"), false, "ended at the start");
  assert.equal(isPlanCancelled({ ...timed, ended_at: start + 3_600_000 }, "UTC"), false, "ended after the start");
  assert.equal(isPlanCancelled({ ...plan, ended_at: Date.parse("2026-06-02T00:30:00.000Z") }, "UTC"), false, "no time: ended on its own day");
  assert.equal(isPlanCancelled({ ...plan, ended_at: Date.parse("2026-06-01T20:00:00.000Z") }, "UTC"), true, "no time: ended the day before");
});

test("a social is over at expires_at, and cancelled when it ended before starts_at", () => {
  const now = START;
  const live = { expires_at: now + 1000, starts_at: null };
  assert.equal(isSocialOver(live, now), false);
  assert.equal(isSocialOver({ ...live, expires_at: now }, now), true);
  assert.equal(isSocialCancelled({ expires_at: now - 5, starts_at: null }, now), false, "free now, ended: it happened");
  assert.equal(isSocialCancelled({ expires_at: now - 5, starts_at: now + DAY }, now), true, "ended before it started");
  assert.equal(isSocialCancelled({ expires_at: now - 5, starts_at: now - 10 }, now), false, "ended after it started");
  assert.equal(isSocialCancelled({ expires_at: now + 5, starts_at: now + DAY }, now), false, "not over yet");
});

type Person = { token: string; user: { id: string } };
type Alert = { kind: string; refId: string | null; readAt: number | null };

async function plans(port: number, host: Person, body: Record<string, unknown>): Promise<string> {
  return (await api(port, "POST", "/api/plans", { token: host.token, body, status: 201 })).plan.id;
}

async function seedEnded(port: number) {
  const start = (name: string, code?: string): Promise<Person> =>
    api(port, "POST", "/api/auth/start", { body: code ? { name, email: testEmail(), code } : { name, email: testEmail() }, status: 201 });
  const alex = await start("Alex");
  const circle = (await api(port, "POST", "/api/circles", { token: alex.token, body: { name: "Friends" }, status: 201 })).circle;
  const bea = await start("Bea", circle.inviteCode);
  const brunch = await plans(port, bea, { note: "Cancelled brunch", date: "2026-06-03", time: "11:00" });
  const run = await plans(port, bea, { note: "Morning run", date: "2026-06-01" });
  const hike = await plans(port, bea, { note: "Old hike" });
  const ski = await plans(port, bea, { note: "Ski trip", date: "2026-06-01", endsOn: "2026-06-03" });
  for (const id of [brunch, run]) {
    await api(port, "POST", `/api/plans/${id}/reply`, { token: alex.token, body: { reply: "in" }, status: 200 });
    await api(port, "POST", `/api/plans/${id}/chat`, { token: bea.token, body: { text: "@Alex hi" }, status: 201 });
  }
  return { alex, bea, circle, brunch, run, hike, ski };
}

test("ended and over events leave alerts, Past (cancelled only) and chat badges, and stay in the calendar month", async () => {
  await withApp(async ({ port, db, advance }) => {
    const { alex, bea, circle, brunch, run, hike, ski } = await seedEnded(port);
    const coffee = (await api(port, "POST", "/api/socials", { token: bea.token, body: { note: "Coffee on the steps" }, status: 201 })).social.id as string;
    const before = (await api(port, "GET", "/api/notifications", { token: alex.token })).notifications as Alert[];
    assert.ok(before.some((row) => row.kind === "chat" && row.refId === `plan:${brunch}`), "the brunch chat alert exists");
    await api(port, "DELETE", `/api/plans/${brunch}`, { token: bea.token, status: 204 });
    await api(port, "DELETE", `/api/plans/${run}`, { token: bea.token, status: 204 });
    await api(port, "DELETE", `/api/socials/${coffee}`, { token: bea.token, status: 204 });
    db.prepare("UPDATE plans SET for_date = '2026-05-30' WHERE id = ?").run(hike);
    db.prepare("UPDATE plans SET created_at = created_at + 1 WHERE id = ?").run(ski);
    advance(DAY);
    await api(port, "POST", "/api/socials", { token: bea.token, body: { note: "Walk" }, status: 201 });

    const month = await api(port, "GET", "/api/calendar-month?from=2026-05-25&to=2026-06-10", { token: alex.token, status: 200 });
    assert.deepEqual(month.plans.map((row: { note: string }) => row.note), ["Old hike", "Morning run", "Ski trip", "Cancelled brunch"], "over plans stay in the month for the calendar to dim, the multi-day plan is on its middle day, the ended future brunch stays");
    assert.deepEqual(month.socials.map((row: { note: string }) => row.note), ["Coffee on the steps", "Walk"]);

    const alerts = await api(port, "GET", "/api/notifications", { token: alex.token, status: 200 });
    const list = alerts.notifications as Alert[];
    const refs = (kind: string) => list.filter((row) => row.kind === kind).map((row) => row.refId);
    assert.ok(refs("plan").includes(ski), "alert of a running plan stays");
    for (const gone of [brunch, run, hike, coffee]) assert.equal(refs("plan").includes(gone) || refs("social").includes(gone), false, "alert of an over event is dropped");
    assert.ok(refs("ended").includes(brunch), "the ended notice stays");
    assert.equal(refs("chat").includes(`plan:${brunch}`), false, "chat alert of a cancelled plan is dropped");
    assert.ok(refs("chat").includes(`plan:${run}`), "chat alert of a plan that happened stays");
    const unread = list.filter((row) => row.readAt == null).length;
    assert.equal(alerts.unreadByCircle[circle.id], unread, "the bell count matches the list");

    const past = await api(port, "GET", "/api/past", { token: alex.token, status: 200 });
    const notes = past.days.flatMap((day: { events: Array<{ note: string }> }) => day.events.map((event) => event.note)).sort();
    assert.deepEqual(notes, ["Coffee on the steps", "Morning run", "Old hike"], "happened events stay, the cancelled brunch is gone");

    const chats = await api(port, "GET", "/api/chats", { token: alex.token, status: 200 });
    const ids = chats.events.map((row: { id: string }) => row.id);
    assert.equal(ids.includes(brunch), false, "no chat row for a cancelled plan");
    assert.ok(ids.includes(run));
    const sum = chats.events.reduce((total: number, row: { unread: number }) => total + row.unread, 0) + chats.circle.unread;
    assert.equal(chats.unreadByCircle[circle.id], sum, "no badge counts the cancelled chat");
    assert.ok(sum >= 1);
  });
});

test("alerts and chat counts of a deleted event are gone too", async () => {
  await withApp(async ({ port, db }) => {
    const { alex, circle, brunch, run } = await seedEnded(port);
    db.prepare("DELETE FROM plans WHERE id = ?").run(brunch);
    const alerts = await api(port, "GET", "/api/notifications", { token: alex.token, status: 200 });
    const list = alerts.notifications as Alert[];
    assert.equal(list.some((row) => row.refId === brunch || row.refId === `plan:${brunch}`), false);
    assert.ok(list.some((row) => row.refId === `plan:${run}`), "a live plan's alert stays");
    const chats = await api(port, "GET", "/api/chats", { token: alex.token, status: 200 });
    assert.equal(chats.events.some((row: { id: string }) => row.id === brunch), false);
    const sum = chats.events.reduce((total: number, row: { unread: number }) => total + row.unread, 0) + chats.circle.unread;
    assert.equal(chats.unreadByCircle[circle.id], sum);
  });
});
