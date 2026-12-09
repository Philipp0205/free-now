import assert from "node:assert/strict";
import test from "node:test";
import { loadConfig } from "../src/config.js";
import { planWhen } from "../src/calendar/calendar.js";
import { shortRange } from "../src/lib/time.js";
import { materializeRecurringPlans } from "../src/social/recurring-plans.js";
import { api, START, testEmail, withApp, type AppCtx } from "./http.js";

// START is Monday 2026-06-01 15:00 UTC. Fri 5, Sat 6 and Sun 7 June are the weekend.
const at = (iso: string) => Date.parse(iso);
const opts = { tz: "UTC" } as const;
const config = loadConfig({ PORT: "3000", DB_PATH: ":memory:", APP_TZ: "UTC" });

type Person = { token: string; user: { id: string } };

async function circleOfTwo(port: number): Promise<{ alex: Person; bea: Person }> {
  const alex = await api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name: "Alex" }, status: 201 });
  const created = await api(port, "POST", "/api/circles", { token: alex.token, body: { name: "friends" }, status: 201 });
  const bea = await api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name: "Bea", code: created.circle.inviteCode }, status: 201 });
  return { alex, bea };
}

async function plan(port: number, host: Person, body: Record<string, unknown>, status = 201) {
  return api(port, "POST", "/api/plans", { token: host.token, body: { note: "Cabin", date: "2026-06-05", ...body }, status });
}

async function raw(port: number, pathname: string, token: string) {
  const response = await fetch(`http://127.0.0.1:${port}${pathname}`, { headers: { authorization: `Bearer ${token}` } });
  return { status: response.status, text: await response.text() };
}

const noteList = (rows: Array<{ note: string }>) => rows.map((row) => row.note);

test("shortRange: one month, two months, and across a year", () => {
  assert.equal(shortRange("2026-12-04", "2026-12-06", "2026-11-30"), "Fri 4 - Sun 6 Dec");
  assert.equal(shortRange("2026-11-27", "2026-11-29", "2026-11-30"), "Fri 27 - Sun 29 Nov");
  assert.equal(shortRange("2026-11-27", "2026-12-01", "2026-11-30"), "Fri 27 Nov - Tue 1 Dec");
  assert.equal(shortRange("2026-12-31", "2027-01-02", "2026-11-30"), "Thu 31 Dec 2026 - Sat 2 Jan 2027");
  assert.equal(shortRange("2027-03-05", "2027-03-07", "2026-11-30"), "Fri 5 - Sun 7 Mar 2027");
  assert.equal(shortRange("2026-12-04", "2026-12-04", "2026-11-30"), "Fri 4 Dec", "one day keeps the old label");
});

test("a plan can end on a later day, all day or timed, and one-day plans stay as they were", async () => {
  await withApp(async ({ port }) => {
    const { alex } = await circleOfTwo(port);
    const allDay = (await plan(port, alex, { note: "All day", endsOn: "2026-06-07" })).plan;
    assert.equal(allDay.endsOn, "2026-06-07");
    assert.equal(allDay.endsAt, null);
    assert.equal(allDay.time, null);
    assert.equal(allDay.whenLabel, "Fri 5 - Sun 7 Jun");

    const timed = (await plan(port, alex, { note: "Timed", time: "19:00", endsAt: "16:00", endsOn: "2026-06-07" })).plan;
    assert.equal(timed.endsAt, at("2026-06-07T16:00:00Z"));
    assert.equal(timed.endsOn, "2026-06-07");

    const clockOnly = (await plan(port, alex, { note: "Clock", time: "19:00", endsAt: "22:00" })).plan;
    assert.equal(clockOnly.endsAt, at("2026-06-05T22:00:00Z"));
    assert.equal(clockOnly.endsOn, null);
    assert.equal(clockOnly.whenLabel, "Friday");

    const plain = (await plan(port, alex, { note: "Plain", endsOn: "2026-06-05" })).plan;
    assert.equal(plain.endsOn, null, "an end date on the start day is one day");

    const overnight = (await plan(port, alex, { note: "Overnight", time: "22:00", durationMin: 480 })).plan;
    assert.equal(overnight.endsAt, at("2026-06-06T06:00:00Z"));
    assert.equal(overnight.endsOn, "2026-06-06");
  }, opts);
});

test("a plan end date before the start, past 30 days, or without an end time for a timed plan is refused", async () => {
  await withApp(async ({ port }) => {
    const { alex } = await circleOfTwo(port);
    const before = await plan(port, alex, { endsOn: "2026-06-04" }, 400);
    assert.match(before.error, /can't be before the start date/);
    const far = await plan(port, alex, { endsOn: "2026-07-06" }, 400);
    assert.match(far.error, /at most 30 days/);
    const noClock = await plan(port, alex, { time: "19:00", endsOn: "2026-06-07" }, 400);
    assert.match(noClock.error, /Add an end time/);
    await plan(port, alex, { endsOn: "2026-02-30" }, 400);
    const sameDayLate = await plan(port, alex, { time: "22:00", endsAt: "21:00", endsOn: "2026-06-05" }, 400);
    assert.match(sameDayLate.error, /after the start/);
    const last = (await plan(port, alex, { endsOn: "2026-07-05" })).plan;
    assert.equal(last.endsOn, "2026-07-05", "exactly 30 days after the start is allowed");
  }, opts);
});

test("a plan end date that is already over is refused", async () => {
  await withApp(async ({ port }) => {
    const { alex } = await circleOfTwo(port);
    const made = (await plan(port, alex, { date: "2026-06-02", time: "09:00", endsAt: "10:00", endsOn: "2026-06-03" })).plan;
    assert.equal(made.endsOn, "2026-06-03");
    const stale = await api(port, "PATCH", `/api/plans/${made.id}`, { token: alex.token, body: { endsAt: "10:00", endsOn: "2026-06-01" }, status: 400 });
    assert.match(stale.error, /can't be before the start date|still ahead/);
  }, opts);
});

test("editing changes or clears the end date, and moving the day moves the whole range", async () => {
  await withApp(async ({ port }) => {
    const { alex } = await circleOfTwo(port);
    const made = (await plan(port, alex, { endsOn: "2026-06-07" })).plan;
    const longer = (await api(port, "PATCH", `/api/plans/${made.id}`, { token: alex.token, body: { endsOn: "2026-06-08" }, status: 200 })).plan;
    assert.equal(longer.endsOn, "2026-06-08");
    const moved = (await api(port, "PATCH", `/api/plans/${made.id}`, { token: alex.token, body: { date: "2026-06-12" }, status: 200 })).plan;
    assert.equal(moved.forDate, "2026-06-12");
    assert.equal(moved.endsOn, "2026-06-15", "the range keeps its length");
    const cleared = (await api(port, "PATCH", `/api/plans/${made.id}`, { token: alex.token, body: { endsAt: null, endsOn: null }, status: 200 })).plan;
    assert.equal(cleared.endsOn, null);
    assert.equal(cleared.whenLabel, "Fri 12 Jun");

    const timed = (await plan(port, alex, { note: "Timed", time: "19:00", endsAt: "16:00", endsOn: "2026-06-07" })).plan;
    const shifted = (await api(port, "PATCH", `/api/plans/${timed.id}`, { token: alex.token, body: { date: "2026-06-12" }, status: 200 })).plan;
    assert.equal(shifted.endsAt, at("2026-06-14T16:00:00Z"));
    assert.equal(shifted.endsOn, "2026-06-14");
    const single = (await api(port, "PATCH", `/api/plans/${timed.id}`, { token: alex.token, body: { endsAt: "22:00", endsOn: null }, status: 200 })).plan;
    assert.equal(single.endsAt, at("2026-06-12T22:00:00Z"));
    assert.equal(single.endsOn, null);
  }, opts);
});

test("a social can end on a later day, and is refused when the end date is before today or has no end time", async () => {
  await withApp(async ({ port }) => {
    const { alex } = await circleOfTwo(port);
    const body = (extra: object) => ({ token: alex.token, body: { note: "Camping", ...extra } });
    const before = await api(port, "POST", "/api/socials", { ...body({ endsAt: "16:00", endsOn: "2026-05-31" }), status: 400 });
    assert.match(before.error, /can't be before the start date/);
    await api(port, "POST", "/api/socials", { ...body({ endsOn: "2026-06-03" }), status: 400 });
    await api(port, "POST", "/api/socials", { ...body({ endsAt: "16:00", endsOn: "2026-07-03" }), status: 400 });
    const made = (await api(port, "POST", "/api/socials", { ...body({ endsAt: "16:00", endsOn: "2026-06-03" }), status: 201 })).social;
    assert.equal(made.endsAt, at("2026-06-03T16:00:00Z"));
    assert.equal(made.expiresAt, made.endsAt, "it stays up until the end");
    const cleared = (await api(port, "PATCH", `/api/socials/${made.id}`, { token: alex.token, body: { endsAt: null, endsOn: null }, status: 200 })).social;
    assert.equal(cleared.endsAt, null);
    assert.equal(cleared.expiresAt, START + 2 * 3_600_000, "clearing restores the default window");
    const edited = (await api(port, "PATCH", `/api/socials/${made.id}`, { token: alex.token, body: { endsAt: "10:00", endsOn: "2026-06-02" }, status: 200 })).social;
    assert.equal(edited.endsAt, at("2026-06-02T10:00:00Z"));
  }, opts);
});

test("a Fri-Sun plan stays on the list and out of the past until it ends, and is on every calendar day", async () => {
  await withApp(async ({ port, at: setNow }) => {
    const { alex, bea } = await circleOfTwo(port);
    await plan(port, alex, { note: "Weekend", endsOn: "2026-06-07" });
    await plan(port, alex, { note: "Timed", time: "19:00", endsAt: "16:00", endsOn: "2026-06-07", date: "2026-06-05" });
    const listed = async (token: string) => noteList((await api(port, "GET", "/api/plans", { token, status: 200 })).plans);
    const past = async () => (await api(port, "GET", "/api/past", { token: alex.token, status: 200 })).days.flatMap((day: any) => noteList(day.events));
    const monthDay = async (day: string) => noteList((await api(port, "GET", `/api/calendar-month?from=${day}&to=${day}`, { token: bea.token, status: 200 })).plans);

    for (const day of ["2026-06-05", "2026-06-06", "2026-06-07"]) {
      assert.deepEqual((await monthDay(day)).sort(), ["Timed", "Weekend"], day);
    }
    assert.deepEqual(await monthDay("2026-06-04"), []);
    assert.deepEqual(await monthDay("2026-06-08"), []);

    setNow(at("2026-06-06T12:00:00Z"));
    assert.deepEqual((await listed(bea.token)).sort(), ["Timed", "Weekend"], "Saturday: both are on");
    assert.deepEqual(await past(), [], "and neither is past");
    await api(port, "POST", `/api/plans/${(await api(port, "GET", "/api/plans", { token: bea.token, status: 200 })).plans[0].id}/reply`, { token: bea.token, body: { reply: "in" }, status: 200 });

    setNow(at("2026-06-07T16:30:00Z"));
    assert.deepEqual(await listed(bea.token), ["Weekend"], "Sunday after 16:00 the timed one is over");
    assert.deepEqual(await past(), ["Timed"]);

    setNow(at("2026-06-08T09:00:00Z"));
    assert.deepEqual(await listed(bea.token), []);
    assert.deepEqual((await past()).sort(), ["Timed", "Weekend"]);
  }, opts);
});

test("the calendar file uses the real multi-day end, for one plan and for the subscribed feed", async () => {
  await withApp(async ({ port }) => {
    const { alex } = await circleOfTwo(port);
    const allDay = (await plan(port, alex, { note: "All day", endsOn: "2026-06-07" })).plan;
    const timed = (await plan(port, alex, { note: "Timed", time: "19:00", endsAt: "16:00", endsOn: "2026-06-07" })).plan;
    const one = (await plan(port, alex, { note: "One", date: "2026-06-06" })).plan;

    const allDayFile = (await raw(port, `/api/plans/${allDay.id}/calendar.ics`, alex.token)).text;
    assert.ok(allDayFile.includes("DTSTART;VALUE=DATE:20260605\r\n"));
    assert.ok(allDayFile.includes("DTEND;VALUE=DATE:20260608\r\n"), "the end day is exclusive: the day after Sunday");
    const timedFile = (await raw(port, `/api/plans/${timed.id}/calendar.ics`, alex.token)).text;
    assert.ok(timedFile.includes("DTSTART:20260605T190000Z\r\n"));
    assert.ok(timedFile.includes("DTEND:20260607T160000Z\r\n"));
    assert.ok(!timedFile.includes("no end time"));
    const oneFile = (await raw(port, `/api/plans/${one.id}/calendar.ics`, alex.token)).text;
    assert.ok(oneFile.includes("DTSTART;VALUE=DATE:20260606\r\n"));
    assert.ok(oneFile.includes("DTEND;VALUE=DATE:20260607\r\n"), "a single all-day plan is as before");

    const turnedOn = await fetch(`http://127.0.0.1:${port}/api/me/calendar-feed`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${alex.token}` },
      body: "{}",
    });
    const url = new URL(((await turnedOn.json()) as { url: string }).url);
    const feed = await (await fetch(`http://127.0.0.1:${port}${url.pathname}`)).text();
    assert.ok(feed.includes("DTEND;VALUE=DATE:20260608\r\n"));
    assert.ok(feed.includes("DTEND:20260607T160000Z\r\n"));
  }, opts);
});

test("planWhen: all-day range, timed multi-day, and single day unchanged", () => {
  assert.deepEqual(planWhen({ for_date: "2026-06-05", at_time: null, ends_on: "2026-06-07" }, "UTC"), { kind: "day", day: "2026-06-05", lastDay: "2026-06-07" });
  assert.deepEqual(planWhen({ for_date: "2026-06-05", at_time: null }, "UTC"), { kind: "day", day: "2026-06-05" });
  assert.deepEqual(
    planWhen({ for_date: "2026-06-05", at_time: "19:00", ends_at: at("2026-06-07T16:00:00Z"), ends_on: "2026-06-07" }, "UTC"),
    { kind: "timed", startMs: at("2026-06-05T19:00:00Z"), endMs: at("2026-06-07T16:00:00Z") },
  );
});

test("a repeating multi-day plan keeps its length in the next one, across midnight too", async () => {
  await withApp(async (ctx: AppCtx) => {
    const { alex } = await circleOfTwo(ctx.port);
    const made = (await plan(ctx.port, alex, { time: "19:00", endsAt: "16:00", endsOn: "2026-06-07", recurrence: "weekly" })).plan;
    const sweep = async (ms: number) => {
      ctx.at(ms);
      await materializeRecurringPlans({ db: ctx.db, push: { async send() {} }, config, now: () => ms });
    };
    const rows = () => ctx.db.prepare("SELECT for_date, at_time, ends_at, ends_on FROM plans ORDER BY for_date").all() as Array<Record<string, any>>;
    const first = rows()[0];
    assert.equal(first.ends_on, "2026-06-07");
    await sweep(at("2026-06-07T15:00:00Z"));
    assert.equal(rows()[0].for_date, first.for_date, "still running, not moved yet");
    await sweep(at("2026-06-07T17:00:00Z"));
    assert.equal(rows().length, 1, "the same row moves");
    const next = rows()[0];
    assert.equal(next.for_date, "2026-06-12");
    assert.equal(next.at_time, "19:00");
    assert.equal(next.ends_at, at("2026-06-14T16:00:00Z"));
    assert.equal(next.ends_on, "2026-06-14");
    assert.ok(made.id);

    const night = (await plan(ctx.port, alex, { note: "Night", date: "2026-06-20", time: "22:00", durationMin: 300, recurrence: "weekly" })).plan;
    await sweep(at("2026-06-21T04:00:00Z"));
    const later = ctx.db.prepare("SELECT for_date, ends_at, ends_on FROM plans WHERE note = 'Night' ORDER BY for_date").all() as Array<Record<string, any>>;
    assert.equal(later.length, 1);
    assert.equal(later[0].for_date, "2026-06-27");
    assert.equal(later[0].ends_at, at("2026-06-28T03:00:00Z"));
    assert.equal(later[0].ends_on, "2026-06-28");
    assert.ok(night.id);
  }, opts);
});
