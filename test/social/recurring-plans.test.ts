import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { loadConfig } from "../../src/config.js";
import { clockLabel, zonedDateTime } from "../../src/lib/time.js";
import type { PushPayload, PushSender } from "../../src/app-kit/web-push.ts";
import { materializeRecurringPlans } from "../../src/social/recurring-plans.js";
import { api, testEmail, withApp, type AppCtx } from "../http.js";

type Person = { token: string; user: { id: string; name: string } };

const TZ = "Europe/Berlin";
const UNKNOWN = "00000000-0000-4000-8000-000000000000";
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]);
const config = loadConfig({ PORT: "3000", DB_PATH: ":memory:", APP_TZ: TZ });
const to = (person: Person) => `https://push.example/${person.user.id}`;

type PlanRow = { id: string; for_date: string; at_time: string | null; ends_at: number | null; ended_at: number | null; recurrence: string | null; series_id: string | null; photo_rev: number | null; lat: number | null };

/** Alex hosts. Bea, Cam and Dan share his circle. Olli has his own. Everyone in Friends has a push endpoint. */
async function seed(port: number) {
  const start = (name: string, code?: string): Promise<Person> =>
    api(port, "POST", "/api/auth/start", { body: code ? { name, email: testEmail(), code } : { name, email: testEmail() }, status: 201 });
  const alex = await start("Alex");
  const circle = (await api(port, "POST", "/api/circles", { token: alex.token, body: { name: "Friends" }, status: 201 })).circle;
  const bea = await start("Bea", circle.inviteCode);
  const cam = await start("Cam", circle.inviteCode);
  const olli = await start("Olli");
  await api(port, "POST", "/api/circles", { token: olli.token, body: { name: "Elsewhere" }, status: 201 });
  for (const person of [alex, bea, cam]) {
    await api(port, "POST", "/api/push/subscribe", { token: person.token, body: { endpoint: to(person), keys: { p256dh: "p", auth: "a" } }, status: 204 });
  }
  return { alex, bea, cam, olli, circle };
}

/** 2026-06-03 is a Wednesday. A weekly token repeats on Wednesdays. */
function makePlan(ctx: AppCtx, host: Person, circleId: string, body: Record<string, unknown> = {}) {
  const plan = { note: "Supper", place: "Hall", date: "2026-06-03", time: "18:00", durationMin: 120, ...body };
  return api(ctx, "POST", `/api/plans?circle=${circleId}`, { token: host.token, body: plan });
}

/** Moves both clocks and runs the rollover once. Returns the endpoints of the pushes it sent. */
async function sweepAt(ctx: AppCtx, ms: number): Promise<string[]> {
  ctx.at(ms);
  const sent: string[] = [];
  const push: PushSender = {
    async send(subscription: { endpoint: string }, _payload: PushPayload) {
      sent.push(subscription.endpoint);
    },
  };
  await materializeRecurringPlans({ db: ctx.db, push, config, now: () => ms });
  return sent.sort();
}

function row(ctx: AppCtx, id: string): PlanRow {
  return ctx.db.prepare("SELECT id, for_date, at_time, ends_at, ended_at, recurrence, series_id, photo_rev, lat FROM plans WHERE id = ?").get(id) as PlanRow;
}

const planCount = (ctx: AppCtx) => Number((ctx.db.prepare("SELECT COUNT(*) AS n FROM plans").get() as { n: number }).n);

const chatUrl = (circleId: string, planId: string) => `/api/plans/${planId}/chat?circle=${circleId}`;

/** After the 3 June plan has ended (21:00 in Berlin). */
const AFTER = Date.parse("2026-06-03T19:00:00Z");

test("create takes a rule object or a legacy token and returns the rule", async () => {
  await withApp(async (ctx) => {
    const { alex, circle } = await seed(ctx.port);
    const rule = { freq: "weekly", interval: 2, start: "2026-06-03", byDay: [4, 1], until: "2026-09-01" };
    const made = (await makePlan(ctx, alex, circle.id, { recurrence: rule })).json.plan;
    assert.deepEqual(made.recurrence, { freq: "weekly", interval: 2, start: "2026-06-04", byDay: [1, 4], until: "2026-09-01" });
    assert.equal(made.forDate, "2026-06-04", "Wednesday snaps forward to the first Thursday");

    const legacy = (await makePlan(ctx, alex, circle.id, { recurrence: "biweekly", note: "Run" })).json.plan;
    assert.deepEqual(legacy.recurrence, { freq: "weekly", interval: 2, start: "2026-06-03", byDay: [3] });
    assert.equal(legacy.forDate, "2026-06-03");

    const plain = (await makePlan(ctx, alex, circle.id, { note: "Once", recurrence: "never" })).json.plan;
    assert.equal(plain.recurrence, null);
  }, { tz: TZ });
});

test("create snaps the date to the rule: Wednesday with a Monday rule lands on Monday", async () => {
  await withApp(async (ctx) => {
    const { alex, circle } = await seed(ctx.port);
    const made = (await makePlan(ctx, alex, circle.id, { recurrence: { freq: "weekly", interval: 1, byDay: [1] } })).json.plan;
    assert.equal(made.forDate, "2026-06-08");
    assert.equal(made.recurrence.start, "2026-06-08");
    assert.equal(row(ctx, made.id).ends_at, zonedDateTime("2026-06-08", "20:00", TZ));
  }, { tz: TZ });
});

test("invalid rules are a 400, on create and on edit", async () => {
  await withApp(async (ctx) => {
    const { alex, circle } = await seed(ctx.port);
    const made = (await makePlan(ctx, alex, circle.id, { recurrence: "weekly" })).json.plan;
    const bad: unknown[] = [
      "daily", 7, { freq: "daily", interval: 0 }, { freq: "weekly", interval: 1, byDay: [] },
      { freq: "monthly", interval: 1, nth: 5, weekday: 1 }, { freq: "daily", interval: 1, until: "2026-06-01", count: 2 },
      { freq: "daily", interval: 1, until: "2026-06-01" },
    ];
    for (const recurrence of bad) {
      assert.equal((await makePlan(ctx, alex, circle.id, { note: "Nope", recurrence })).status, 400, JSON.stringify(recurrence));
      const edit = await api(ctx, "PATCH", `/api/plans/${made.id}?circle=${circle.id}`, { token: alex.token, body: { recurrence } });
      assert.equal(edit.status, 400, JSON.stringify(recurrence));
    }
    assert.equal(planCount(ctx), 1);
  }, { tz: TZ });
});

test("a weekly plan moves to its next day once it ends, on the same row", async () => {
  await withApp(async (ctx) => {
    const { alex, bea, cam, circle } = await seed(ctx.port);
    const made = (await makePlan(ctx, alex, circle.id, { recurrence: "weekly", description: "Bring snacks", cardColor: 4, lat: 52.5, lng: 13.4 })).json.plan;

    assert.deepEqual(await sweepAt(ctx, Date.parse("2026-06-03T15:00:00Z")), [], "not over yet, nothing happens");
    assert.equal(row(ctx, made.id).for_date, "2026-06-03");

    ctx.db.prepare("INSERT INTO plan_moments (plan_id, moment_at, notified_at) VALUES (?, ?, ?)").run(made.id, AFTER - 1, AFTER - 1);
    assert.deepEqual(await sweepAt(ctx, AFTER), [to(bea), to(cam)].sort(), "friends hear about it, the host does not");
    assert.equal(ctx.db.prepare("SELECT 1 FROM plan_moments WHERE plan_id = ?").get(made.id), undefined, "the next occurrence gets its own Taco moment");
    const next = row(ctx, made.id);
    assert.equal(planCount(ctx), 1, "no new row");
    assert.equal(next.for_date, "2026-06-10");
    assert.equal(next.at_time, "18:00");
    assert.equal(next.ends_at, zonedDateTime("2026-06-10", "20:00", TZ));
    assert.equal(next.lat, 52.5, "the pin stays");

    const list = (await api(ctx, "GET", `/api/plans?circle=${circle.id}`, { token: bea.token, status: 200 })).json.plans as Array<Record<string, any>>;
    assert.equal(list.length, 1);
    assert.equal(list[0].id, made.id);
    assert.equal(list[0].description, "Bring snacks");
    assert.equal(list[0].shareId, made.shareId, "same share link");
    assert.equal(list[0].recurrence.freq, "weekly");
  }, { tz: TZ });
});

test("a natural rollover updates the existing subscribed calendar event", async () => {
  await withApp(async (ctx) => {
    const { alex, circle } = await seed(ctx.port);
    const made = (await makePlan(ctx, alex, circle.id, { recurrence: "weekly" })).json.plan;
    const response = await fetch(`http://127.0.0.1:${ctx.port}/api/me/calendar-feed`, {
      method: "POST", headers: { authorization: `Bearer ${alex.token}`, "content-type": "application/json" }, body: "{}",
    });
    const feedPath = new URL(((await response.json()) as { url: string }).url).pathname;
    const read = async () => (await fetch(`http://127.0.0.1:${ctx.port}${feedPath}`)).text();
    const field = (text: string, name: string) => text.split("\r\n").find((line) => line.startsWith(`${name}:`))?.slice(name.length + 1) ?? "";
    const before = await read();
    await sweepAt(ctx, AFTER);
    const after = await read();
    assert.equal(field(after, "UID"), field(before, "UID"));
    assert.notEqual(field(after, "DTSTART"), field(before, "DTSTART"));
    assert.ok(Number(field(after, "SEQUENCE")) > Number(field(before, "SEQUENCE")));
    assert.ok(field(after, "LAST-MODIFIED") > field(before, "LAST-MODIFIED"));
    assert.ok(field(after, "DTSTAMP") > field(before, "DTSTAMP"));
  }, { tz: TZ });
});

test("one row, one chat: messages and joins stay and the chat is writable again", async () => {
  await withApp(async (ctx) => {
    const { alex, bea, cam, circle } = await seed(ctx.port);
    const made = (await makePlan(ctx, alex, circle.id, { recurrence: "weekly" })).json.plan;
    await api(ctx, "POST", chatUrl(circle.id, made.id), { token: bea.token, body: { text: "I bring cake" }, status: 201 });
    await api(ctx, "POST", `/api/plans/${made.id}/join?circle=${circle.id}`, { token: bea.token, status: 200 });
    await api(ctx, "POST", `/api/plans/${made.id}/reply?circle=${circle.id}`, { token: cam.token, body: { reply: "maybe" }, status: 200 });
    const chatId = (await api(ctx, "GET", chatUrl(circle.id, made.id), { token: bea.token, status: 200 })).json.chat.id;

    await api(ctx, "DELETE", `/api/plans/${made.id}?circle=${circle.id}`, { token: alex.token, status: 204 });
    const after = (await api(ctx, "GET", chatUrl(circle.id, made.id), { token: bea.token, status: 200 })).json.chat;
    assert.equal(after.id, chatId);
    assert.equal(after.closed, false, "the chat is open again");
    assert.ok(after.messages.some((message: { text: string }) => message.text === "I bring cake"));
    await api(ctx, "POST", chatUrl(circle.id, made.id), { token: cam.token, body: { text: "See you Wednesday" }, status: 201 });

    assert.equal(row(ctx, made.id).ended_at, null);
    const joins = ctx.db.prepare("SELECT COUNT(*) AS n FROM plan_joins WHERE plan_id = ?").get(made.id) as { n: number };
    assert.equal(Number(joins.n), 2, "attendees stay on the plan");
    const chats = ctx.db.prepare("SELECT COUNT(*) AS n FROM chats WHERE kind = 'plan'").get() as { n: number };
    assert.equal(Number(chats.n), 1);
  }, { tz: TZ });
});

test("a second sweep changes nothing and sends no second push", async () => {
  await withApp(async (ctx) => {
    const { alex, circle } = await seed(ctx.port);
    const made = (await makePlan(ctx, alex, circle.id, { recurrence: "weekly" })).json.plan;
    assert.equal((await sweepAt(ctx, AFTER)).length, 2);
    assert.deepEqual(await sweepAt(ctx, AFTER + 60_000), []);
    assert.equal(row(ctx, made.id).for_date, "2026-06-10");
    assert.equal(planCount(ctx), 1);
  }, { tz: TZ });
});

test("the rule stops after count and after until", async () => {
  await withApp(async (ctx) => {
    const { alex, circle } = await seed(ctx.port);
    const counted = (await makePlan(ctx, alex, circle.id, { note: "Counted", recurrence: { freq: "daily", interval: 7, count: 2 } })).json.plan;
    const untilled = (await makePlan(ctx, alex, circle.id, { note: "Until", recurrence: { freq: "weekly", interval: 1, byDay: [3], until: "2026-06-10" } })).json.plan;
    await sweepAt(ctx, AFTER);
    assert.equal(row(ctx, counted.id).for_date, "2026-06-10");
    assert.equal(row(ctx, untilled.id).for_date, "2026-06-10");
    await sweepAt(ctx, Date.parse("2026-06-10T19:00:00Z"));
    for (const plan of [counted, untilled]) {
      const done = row(ctx, plan.id);
      assert.equal(done.for_date, "2026-06-10", "no further move");
      assert.equal(done.recurrence, null, "the rule is cleared");
      assert.equal(done.lat, null);
    }
    assert.equal(planCount(ctx), 2);
  }, { tz: TZ });
});

test("a host behind a missed sweep skips to the next day still ahead", async () => {
  await withApp(async (ctx) => {
    const { alex, circle } = await seed(ctx.port);
    const made = (await makePlan(ctx, alex, circle.id, { recurrence: "weekly" })).json.plan;
    await sweepAt(ctx, Date.parse("2026-06-20T10:00:00Z"));
    assert.equal(row(ctx, made.id).for_date, "2026-06-24");
  }, { tz: TZ });
});

test("an old row of the series on the next day is skipped", async () => {
  await withApp(async (ctx) => {
    const { alex, circle } = await seed(ctx.port);
    const made = (await makePlan(ctx, alex, circle.id, { recurrence: "weekly" })).json.plan;
    const seriesId = row(ctx, made.id).series_id;
    ctx.db.prepare(
      "INSERT INTO plans (id, circle_id, creator_id, note, for_date, created_at, series_id) SELECT 'old', circle_id, creator_id, note, '2026-06-10', created_at, series_id FROM plans WHERE id = ?",
    ).run(made.id);
    assert.equal(row(ctx, "old").series_id, seriesId);
    await sweepAt(ctx, AFTER);
    assert.equal(row(ctx, made.id).for_date, "2026-06-17");
  }, { tz: TZ });
});

test("Stop repeating: only the host, and nothing moves after it ends", async () => {
  await withApp(async (ctx) => {
    const { alex, bea, olli, circle } = await seed(ctx.port);
    const made = (await makePlan(ctx, alex, circle.id, { recurrence: "weekly" })).json.plan;
    const patch = (person: Person, recurrence: unknown) =>
      api(ctx, "PATCH", `/api/plans/${made.id}?circle=${circle.id}`, { token: person.token, body: { recurrence } });

    assert.equal((await patch(bea, null)).status, 403, "a friend cannot stop it");
    assert.equal((await patch(bea, { freq: "daily", interval: 1 })).status, 403, "or change it");
    assert.notEqual((await patch(olli, null)).status, 200, "an outsider cannot either");
    assert.notEqual(row(ctx, made.id).recurrence, null);

    const stopped = await patch(alex, null);
    assert.equal(stopped.status, 200);
    assert.equal(stopped.json.plan.recurrence, null);
    assert.equal((await patch(alex, "never")).status, 200, "never means the same");

    assert.deepEqual(await sweepAt(ctx, AFTER), []);
    assert.equal(row(ctx, made.id).for_date, "2026-06-03");
  }, { tz: TZ });
});

test("a host edit changes the rule, and moving the date re-anchors it", async () => {
  await withApp(async (ctx) => {
    const { alex, circle } = await seed(ctx.port);
    const made = (await makePlan(ctx, alex, circle.id, { recurrence: "weekly" })).json.plan;
    const patch = (body: Record<string, unknown>) =>
      api(ctx, "PATCH", `/api/plans/${made.id}?circle=${circle.id}`, { token: alex.token, body, status: 200 });
    const monthly = (await patch({ recurrence: { freq: "monthly", interval: 1, nth: 2, weekday: 1 } })).json.plan;
    assert.equal(monthly.forDate, "2026-06-08");
    assert.equal(monthly.recurrence.start, "2026-06-08");
    const moved = (await patch({ date: "2026-06-20" })).json.plan;
    assert.equal(moved.forDate, "2026-07-13", "re-anchored on the 20th, the next 2nd Monday is in July");
    assert.equal(moved.recurrence.start, "2026-07-13");
    const day = (await patch({ recurrence: { freq: "monthly", interval: 1, monthDay: 31 } })).json.plan;
    assert.equal(day.forDate, "2026-07-31");
    assert.equal((await patch({ date: "2026-08-02" })).json.plan.forDate, "2026-08-31", "keeps its day of the month");
  }, { tz: TZ });
});

test("repeating plans sort among the others by date", async () => {
  await withApp(async (ctx) => {
    const { alex, bea, circle } = await seed(ctx.port);
    const repeating = (await makePlan(ctx, alex, circle.id, { note: "Weekly", recurrence: "weekly" })).json.plan;
    await makePlan(ctx, alex, circle.id, { note: "Early", date: "2026-06-06" });
    await makePlan(ctx, alex, circle.id, { note: "Late", date: "2026-06-12" });
    await sweepAt(ctx, AFTER);
    const list = (await api(ctx, "GET", `/api/plans?circle=${circle.id}`, { token: bea.token, status: 200 })).json.plans as Array<{ id: string; note: string }>;
    assert.deepEqual(list.map((plan) => plan.note), ["Early", "Weekly", "Late"]);
    assert.equal(list[1].id, repeating.id);
  }, { tz: TZ });
});

test("a private plan keeps its guest list, and hidden friends get nothing", async () => {
  await withApp(async (ctx) => {
    const { alex, bea, cam, circle } = await seed(ctx.port);
    const made = (await makePlan(ctx, alex, circle.id, { recurrence: "weekly", invitees: [bea.user.id] })).json.plan;
    assert.deepEqual(await sweepAt(ctx, AFTER), [to(bea)], "only Bea is told");
    const join = (person: Person, id: string) => api(ctx, "POST", `/api/plans/${id}/join?circle=${circle.id}`, { token: person.token });
    assert.equal((await join(cam, made.id)).status, 404, "Cam sees the same 404 as a missing plan");
    assert.equal((await join(cam, UNKNOWN)).status, 404);
    assert.equal((await join(bea, made.id)).status, 200);
    const camList = (await api(ctx, "GET", `/api/plans?circle=${circle.id}`, { token: cam.token, status: 200 })).json.plans;
    assert.deepEqual(camList, []);
  }, { tz: TZ });
});

test("the cover photo stays with the plan", async () => {
  await withApp(async (ctx) => {
    const { alex, circle } = await seed(ctx.port);
    const made = (await makePlan(ctx, alex, circle.id, { recurrence: "weekly" })).json.plan;
    const put = await fetch(`http://127.0.0.1:${ctx.port}/api/plans/${made.id}/photo`, {
      method: "PUT",
      headers: { authorization: `Bearer ${alex.token}`, "content-type": "application/octet-stream" },
      body: new Uint8Array(JPEG),
    });
    assert.equal(put.status, 200);
    const rev = row(ctx, made.id).photo_rev;
    await sweepAt(ctx, AFTER);
    assert.ok(rev);
    assert.equal(row(ctx, made.id).photo_rev, rev);
    assert.deepEqual(fs.readFileSync(path.join(config.eventPhotosDir, `plan-${made.id}.jpg`)), JPEG);
  }, { tz: TZ });
});

test("socials never repeat", async () => {
  await withApp(async (ctx) => {
    const { alex, circle } = await seed(ctx.port);
    const bad = await api(ctx, "POST", `/api/socials?circle=${circle.id}`, { token: alex.token, body: { note: "Walk", recurrence: "weekly" } });
    assert.equal(bad.status, 400);
    const social = (await api(ctx, "POST", `/api/socials?circle=${circle.id}`, { token: alex.token, body: { note: "Walk", recurrence: "never" }, status: 201 })).json.social;
    assert.equal(social.recurrence, undefined, "no recurrence field on a social");
    const edit = await api(ctx, "PATCH", `/api/socials/${social.id}?circle=${circle.id}`, { token: alex.token, body: { recurrence: "monthly" } });
    assert.equal(edit.status, 400);
    const cols = (ctx.db.prepare("PRAGMA table_info(socials)").all() as Array<{ name: string }>).map((col) => col.name);
    assert.ok(!cols.includes("recurrence") && !cols.includes("series_id"));
  }, { tz: TZ });
});

test("a repeat across a DST change keeps the local end time", async () => {
  await withApp(async (ctx) => {
    const { alex, circle } = await seed(ctx.port);
    ctx.at(Date.parse("2026-03-20T10:00:00Z"));
    const made = (await makePlan(ctx, alex, circle.id, { recurrence: "weekly", date: "2026-03-22", time: "15:00", durationMin: 120 })).json.plan;
    await sweepAt(ctx, Date.parse("2026-03-22T20:00:00Z"));
    const next = row(ctx, made.id);
    assert.equal(next.for_date, "2026-03-29");
    assert.equal(clockLabel(next.ends_at as number, TZ), "17:00");
    assert.equal(next.ends_at, zonedDateTime("2026-03-29", "17:00", TZ));
  }, { tz: TZ });
});

test("a rolled-over repeating plan is not also listed as recently ended", async () => {
  await withApp(async (ctx) => {
    const { alex, bea, circle } = await seed(ctx.port);
    const made = (await makePlan(ctx, alex, circle.id, { recurrence: "weekly" })).json.plan;
    await sweepAt(ctx, AFTER);
    assert.equal(row(ctx, made.id).for_date, "2026-06-10");
    const body = (await api(ctx, "GET", `/api/plans?circle=${circle.id}`, { token: bea.token, status: 200 })).json;
    assert.deepEqual(body.plans.map((plan: { id: string }) => plan.id), [made.id]);
    assert.deepEqual(body.recentlyEnded, [], "the moved plan is live again, not recently ended");
  }, { tz: TZ });
});
