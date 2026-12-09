import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { sweepMomentPhotos, writeEventPhoto } from "../../src/lib/event-photo.js";
import { getPlan } from "../../src/db.js";
import { planPayload } from "../../src/social/payload.js";
import {
  DEFAULT_MOMENT_WINDOW_MS,
  momentState,
  momentWindow,
  pickMomentAt,
  scheduleMoments,
  sendDueMoments,
} from "../../src/social/moment.js";
import { api, START, testEmail, withApp, type AppCtx, type SentPush } from "../http.js";

const HOUR = 3_600_000;
const MINUTE = 60_000;
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]);
const GIF = Buffer.from("GIF89a\x01\x00\x01\x00", "latin1");
const NINE = Date.parse("2026-06-01T09:00:00.000Z");

type Person = { token: string; user: { id: string } };
type Ctx = AppCtx<SentPush>;

test("the moment sweep removes files without a row and keeps the rest", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "moment-sweep-"));
  const keep = "11111111-1111-4111-8111-111111111111";
  const gone = "22222222-2222-4222-8222-222222222222";
  await writeEventPhoto(dir, "moment", keep, JPEG);
  await writeEventPhoto(dir, "moment", gone, JPEG);
  await writeEventPhoto(dir, "chat", gone, JPEG);
  assert.equal(await sweepMomentPhotos(dir, () => new Set([keep])), 1);
  assert.deepEqual(fs.readdirSync(dir).sort(), [`chat-${gone}.jpg`, `moment-${keep}.jpg`]);
  fs.rmSync(dir, { recursive: true });
});

test("pickMomentAt stays inside [start, end) on whole minutes", () => {
  const window = { start: NINE, end: NINE + 2 * HOUR };
  for (const random of [0, 0.000001, 0.25, 0.5, 0.75, 0.999999, 1]) {
    const at = pickMomentAt(window, () => random);
    assert.ok(at >= window.start && at < window.end, `random ${random}`);
    assert.equal(at % MINUTE, 0);
  }
  assert.equal(pickMomentAt(window, () => 0), window.start);
  assert.equal(pickMomentAt(window, () => 0.999999), window.end - MINUTE);
  const odd = { start: NINE + 20_000, end: NINE + 5 * MINUTE + 10_000 };
  for (let i = 0; i < 200; i += 1) {
    const at = pickMomentAt(odd);
    assert.ok(at >= odd.start && at < odd.end && at % MINUTE === 0);
  }
});

test("momentWindow: two hours by default, ends_at when set, nothing without a start time", () => {
  const plan = { for_date: "2026-06-01", at_time: "09:00", ends_at: null };
  assert.deepEqual(momentWindow(plan, "UTC"), { start: NINE, end: NINE + DEFAULT_MOMENT_WINDOW_MS });
  assert.equal(DEFAULT_MOMENT_WINDOW_MS, 2 * HOUR);
  assert.deepEqual(momentWindow({ ...plan, ends_at: NINE + 5 * HOUR }, "UTC"), { start: NINE, end: NINE + 5 * HOUR });
  assert.equal(momentWindow({ ...plan, at_time: null }, "UTC"), null);
  assert.deepEqual(momentWindow(plan, "Europe/Berlin"), { start: NINE - 2 * HOUR, end: NINE }, "the app zone decides");
});

test("momentState covers none, pending, open, done and missed", () => {
  const base = { momentAt: 1000, photos: 0, over: false, now: 500, endedAt: null };
  assert.equal(momentState({ ...base, momentAt: null }), "none");
  assert.equal(momentState(base), "pending");
  assert.equal(momentState({ ...base, now: 1000 }), "open");
  assert.equal(momentState({ ...base, now: 1000, photos: 1 }), "done");
  assert.equal(momentState({ ...base, now: 2000, over: true }), "missed");
  assert.equal(momentState({ ...base, now: 2000, over: true, photos: 2 }), "done", "a photo wins after the end too");
  assert.equal(momentState({ ...base, now: 2000, over: true, endedAt: 900 }), "none", "ended before the moment came");
  assert.equal(momentState({ ...base, momentAt: null, photos: 1 }), "done");
});

/** Alex hosts a plan at 14:00 (so it is on at START, 15:00 UTC). Bea is in. Cam is in the circle but not in. Olli is outside. */
async function seed(ctx: Ctx, planBody: Record<string, unknown> = {}) {
  const start = async (name: string, code?: string): Promise<Person> =>
    (await api(ctx, "POST", "/api/auth/start", { body: code ? { name, email: testEmail(), code } : { name, email: testEmail() }, status: 201 })).json;
  const alex = await start("Alex");
  const circle = (await api(ctx, "POST", "/api/circles", { token: alex.token, body: { name: "Friends" }, status: 201 })).json.circle;
  const bea = await start("Bea", circle.inviteCode);
  const cam = await start("Cam", circle.inviteCode);
  const olli = await start("Olli");
  await api(ctx, "POST", "/api/circles", { token: olli.token, body: { name: "Elsewhere" }, status: 201 });
  for (const [person, name] of [[alex, "alex"], [bea, "bea"], [cam, "cam"]] as const) {
    await api(ctx, "POST", "/api/push/subscribe", {
      token: person.token,
      body: { endpoint: `https://push.example/${name}`, keys: { p256dh: "p", auth: "a" } },
      status: 204,
    });
  }
  const body = { note: "Supper", place: "Hall", date: "2026-06-01", time: "16:00", ...planBody };
  const plan = (await api(ctx, "POST", `/api/plans?circle=${circle.id}`, { token: alex.token, body, status: 201 })).json.plan;
  // The API wants a time still ahead, so move the start back to make the plan already under way.
  ctx.db.prepare("UPDATE plans SET at_time = '14:00' WHERE id = ?").run(plan.id);
  await api(ctx, "POST", `/api/plans/${plan.id}/join`, { token: bea.token, status: 200 });
  ctx.sent.length = 0;
  return { alex, bea, cam, olli, circle, plan };
}

const setMoment = (ctx: Ctx, planId: string, at: number, notified: number | null = null) =>
  ctx.db.prepare("INSERT OR REPLACE INTO plan_moments (plan_id, moment_at, notified_at) VALUES (?, ?, ?)").run(planId, at, notified);

const momentAt = (ctx: Ctx, planId: string) =>
  (ctx.db.prepare("SELECT moment_at FROM plan_moments WHERE plan_id = ?").get(planId) as { moment_at: number } | undefined)?.moment_at;

test("scheduleMoments is idempotent and skips plans without a time", async () => {
  await withApp(async (ctx) => {
    const { plan, circle, alex } = await seed(ctx);
    const untimed = (await api(ctx, "POST", `/api/plans?circle=${circle.id}`, { token: alex.token, body: { note: "Chill", place: "Park", date: "2026-06-01" }, status: 201 })).json.plan;
    scheduleMoments(ctx.db, START, "UTC", () => 0.5);
    const first = momentAt(ctx, plan.id);
    assert.ok(first !== undefined && first >= START && first < NINE + 7 * HOUR, "picked from now on");
    scheduleMoments(ctx.db, START + 5 * MINUTE, "UTC", () => 0.9);
    assert.equal(momentAt(ctx, plan.id), first, "a second run keeps it");
    assert.equal(momentAt(ctx, untimed.id), undefined, "no at_time, no moment");
  }, { sent: "envelope" });
});

test("a time edit re-picks an unnotified moment, never a notified one", async () => {
  await withApp(async (ctx) => {
    const { plan } = await seed(ctx);
    scheduleMoments(ctx.db, START, "UTC", () => 0);
    assert.equal(momentAt(ctx, plan.id), START);
    ctx.db.prepare("UPDATE plans SET at_time = '15:30' WHERE id = ?").run(plan.id);
    scheduleMoments(ctx.db, START, "UTC", () => 0);
    assert.equal(momentAt(ctx, plan.id), START + 30 * MINUTE, "moved into the new window");
    ctx.db.prepare("UPDATE plan_moments SET notified_at = ? WHERE plan_id = ?").run(START, plan.id);
    ctx.db.prepare("UPDATE plans SET at_time = '16:30' WHERE id = ?").run(plan.id);
    scheduleMoments(ctx.db, START, "UTC", () => 0);
    assert.equal(momentAt(ctx, plan.id), START + 30 * MINUTE, "a notified moment stays");
  }, { sent: "envelope" });
});

test("sendDueMoments pushes each attendee once and nobody else", async () => {
  await withApp(async (ctx) => {
    const { plan } = await seed(ctx);
    setMoment(ctx, plan.id, START - MINUTE);
    assert.equal(await sendDueMoments(ctx.db, pushOf(ctx), START, "UTC"), 1);
    assert.equal(await sendDueMoments(ctx.db, pushOf(ctx), START + MINUTE, "UTC"), 0, "claimed once");
    const to = ctx.sent.map((item) => item.endpoint).sort();
    assert.deepEqual(to, ["https://push.example/alex", "https://push.example/bea"]);
    const payload = ctx.sent[0].payload;
    assert.equal(payload.title, "🌮 Taco moment!");
    assert.equal(payload.body, "Snap the group now");
    assert.equal(payload.url, `/?plan=${plan.id}&moment=1`);
    assert.equal(payload.tag, `plan-moment:${plan.id}`);
  }, { sent: "envelope" });
});

test("sendDueMoments skips a plan that already has a photo, and an ended plan is only marked", async () => {
  await withApp(async (ctx) => {
    const { plan, alex, circle } = await seed(ctx);
    setMoment(ctx, plan.id, START - MINUTE);
    ctx.db.prepare("INSERT INTO plan_moment_photos (id, plan_id, user_id, created_at) VALUES ('p1', ?, ?, ?)").run(plan.id, alex.user.id, START);
    assert.equal(await sendDueMoments(ctx.db, pushOf(ctx), START, "UTC"), 0);
    const marked = ctx.db.prepare("SELECT notified_at FROM plan_moments WHERE plan_id = ?").get(plan.id) as { notified_at: number | null };
    assert.equal(marked.notified_at, START, "marked, not pushed");

    const early = (await api(ctx, "POST", `/api/plans?circle=${circle.id}`, { token: alex.token, body: { note: "Brunch", place: "Cafe", date: "2026-06-01", time: "16:00" }, status: 201 })).json.plan;
    ctx.db.prepare("UPDATE plans SET at_time = '10:00' WHERE id = ?").run(early.id);
    ctx.sent.length = 0;
    setMoment(ctx, early.id, NINE + 30 * MINUTE);
    ctx.db.prepare("UPDATE plans SET ended_at = ? WHERE id = ?").run(NINE + 90 * MINUTE, early.id);
    assert.equal(await sendDueMoments(ctx.db, pushOf(ctx), START, "UTC"), 0);
    assert.deepEqual(ctx.sent, []);
    const done = ctx.db.prepare("SELECT notified_at FROM plan_moments WHERE plan_id = ?").get(early.id) as { notified_at: number | null };
    assert.equal(done.notified_at, START);
  }, { sent: "envelope" });
});

/** The recorder the app uses, so sendDueMoments records into ctx.sent. */
function pushOf(ctx: Ctx) {
  return {
    async send(subscription: { endpoint: string }, payload: any) {
      ctx.sent.push({ endpoint: subscription.endpoint, payload });
    },
  };
}

const upload = (ctx: Ctx, planId: string, token: string | null, data: Buffer) =>
  fetch(`http://127.0.0.1:${ctx.port}/api/plans/${planId}/moment/photos`, {
    method: "POST",
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), "content-type": "application/octet-stream" },
    body: new Uint8Array(data),
  });

const fetchPhoto = (ctx: Ctx, planId: string, photoId: string, token: string) =>
  fetch(`http://127.0.0.1:${ctx.port}/api/plans/${planId}/moment/photos/${photoId}`, { headers: { authorization: `Bearer ${token}` } });

const listed = async (ctx: Ctx, person: Person, circleId: string, planId: string) => {
  const plans = (await api(ctx, "GET", `/api/plans?circle=${circleId}`, { token: person.token, status: 200 })).json.plans as Array<Record<string, any>>;
  return plans.find((item) => item.id === planId)!;
};

test("an attendee uploads, the other attendee sees and fetches it", async () => {
  await withApp(async (ctx) => {
    const { plan, alex, bea, circle } = await seed(ctx);
    setMoment(ctx, plan.id, START - MINUTE);
    assert.equal((await listed(ctx, bea, circle.id, plan.id)).moment.state, "open");

    const posted = await upload(ctx, plan.id, alex.token, JPEG);
    assert.equal(posted.status, 201);
    const { id, state } = (await posted.json()) as { id: string; state: string };
    assert.equal(state, "done");

    const row = (await listed(ctx, bea, circle.id, plan.id)).moment;
    assert.equal(row.state, "done");
    assert.deepEqual(row.photos.map((photo: any) => [photo.id, photo.userId, photo.userName]), [[id, alex.user.id, "Alex"]]);
    const got = await fetchPhoto(ctx, plan.id, id, bea.token);
    assert.equal(got.status, 200);
    assert.equal(got.headers.get("content-type"), "image/jpeg");
    assert.match(got.headers.get("cache-control") ?? "", /^private/);
    assert.deepEqual(Buffer.from(await got.arrayBuffer()), JPEG);

    assert.equal((await upload(ctx, plan.id, bea.token, JPEG)).status, 201, "extras are fine");
    assert.equal((await listed(ctx, alex, circle.id, plan.id)).moment.photos.length, 2);
  });
});

test("people who are not In cannot upload, outsiders get 404, and attendees see canSnap", async () => {
  await withApp(async (ctx) => {
    const { plan, alex, cam, olli, circle } = await seed(ctx);
    setMoment(ctx, plan.id, START - MINUTE);
    assert.equal((await listed(ctx, alex, circle.id, plan.id)).moment.canSnap, true);
    assert.equal("moment" in (await listed(ctx, cam, circle.id, plan.id)), false, "open: a non-attendee sees nothing");
    assert.equal((await upload(ctx, plan.id, cam.token, JPEG)).status, 403);
    const { id } = (await (await upload(ctx, plan.id, alex.token, JPEG)).json()) as { id: string };
    assert.equal((await upload(ctx, plan.id, cam.token, JPEG)).status, 403);
    assert.equal((await upload(ctx, plan.id, olli.token, JPEG)).status, 404);
    assert.equal((await fetchPhoto(ctx, plan.id, id, olli.token)).status, 404);
    assert.equal((await upload(ctx, "00000000-0000-4000-8000-000000000000", alex.token, JPEG)).status, 404);
    assert.equal((await upload(ctx, plan.id, null, JPEG)).status, 401);
    assert.equal((await fetchPhoto(ctx, plan.id, "nope", alex.token)).status, 404);
  });
});

test("a circle member who is not In sees the finished moment and its photo, an outsider sees nothing", async () => {
  await withApp(async (ctx) => {
    const { plan, alex, cam, olli, circle } = await seed(ctx);
    setMoment(ctx, plan.id, START - MINUTE);
    const { id } = (await (await upload(ctx, plan.id, alex.token, JPEG)).json()) as { id: string };
    const row = (await listed(ctx, cam, circle.id, plan.id)).moment;
    assert.equal(row.state, "done");
    assert.equal(row.canSnap, false);
    assert.deepEqual(row.photos.map((photo: any) => photo.id), [id]);
    const got = await fetchPhoto(ctx, plan.id, id, cam.token);
    assert.equal(got.status, 200);
    assert.deepEqual(Buffer.from(await got.arrayBuffer()), JPEG);
    assert.equal((await fetchPhoto(ctx, plan.id, id, olli.token)).status, 404);
    const planBody = (await api(ctx, "GET", `/api/plans/${plan.id}`, { token: olli.token })).json;
    assert.equal(JSON.stringify(planBody).includes(id), false, "an outsider never gets the photo id");
    assert.equal(JSON.stringify(row).includes(String(START - MINUTE)), false, "moment_at is never sent");
  });
});

test("a private plan gives nothing to a circle member who is not invited", async () => {
  await withApp(async (ctx) => {
    const { plan, alex, bea, cam, circle } = await seed(ctx);
    await api(ctx, "PATCH", `/api/plans/${plan.id}?circle=${circle.id}`, { token: alex.token, body: { invitees: [bea.user.id] }, status: 200 });
    setMoment(ctx, plan.id, START - MINUTE);
    const { id } = (await (await upload(ctx, plan.id, alex.token, JPEG)).json()) as { id: string };
    assert.equal((await fetchPhoto(ctx, plan.id, id, cam.token)).status, 404);
    assert.equal((await upload(ctx, plan.id, cam.token, JPEG)).status, 404);
    assert.equal((await fetchPhoto(ctx, plan.id, id, bea.token)).status, 200);
    assert.equal((await listed(ctx, cam, circle.id, plan.id)), undefined);
  });
});

test("a photo is refused while pending, after the end, and for a bad body", async () => {
  await withApp(async (ctx) => {
    const { plan, alex, circle } = await seed(ctx);
    setMoment(ctx, plan.id, START + HOUR);
    const pending = await upload(ctx, plan.id, alex.token, JPEG);
    assert.equal(pending.status, 409);
    assert.ok(((await pending.json()) as { error: string }).error.length > 0);
    const hidden = await listed(ctx, alex, circle.id, plan.id);
    assert.equal(hidden.moment.state, "pending");
    assert.equal(JSON.stringify(hidden).includes(String(START + HOUR)), false, "moment_at is never sent");

    setMoment(ctx, plan.id, START - MINUTE);
    assert.equal((await upload(ctx, plan.id, alex.token, GIF)).status, 415);
    assert.equal((await upload(ctx, plan.id, alex.token, Buffer.alloc(700 * 1024, 0xff))).status, 413);

    ctx.at(START + 24 * HOUR);
    assert.equal((await upload(ctx, plan.id, alex.token, JPEG)).status, 409);
    // An over plan leaves the list, so read the payload the same way the list does.
    const over = planPayload(ctx.db, getPlan(ctx.db, plan.id)!, "2026-06-02", alex.user.id, START + 24 * HOUR);
    assert.equal(over.moment?.state, "missed");
  });
});

test("Past events carry the finished moment for everyone who sees the plan, and none for outsiders", async () => {
  await withApp(async (ctx) => {
    const { plan, alex, bea, cam, olli } = await seed(ctx);
    setMoment(ctx, plan.id, START - MINUTE, START - MINUTE);
    ctx.at(START + 24 * HOUR);
    type PastBody = { days: Array<{ events: Array<{ id: string; moment?: { state: string; canSnap: boolean; photos: unknown[] } }> }> };
    const pastEvent = async (token: string) =>
      ((await api(ctx, "GET", "/api/past", { token, status: 200 })).json as PastBody).days.flatMap((day) => day.events).find((event) => event.id === plan.id);
    assert.equal((await pastEvent(bea.token))?.moment?.state, "missed");
    assert.equal((await pastEvent(bea.token))?.moment?.canSnap, true);
    const forCam = await pastEvent(cam.token);
    assert.equal(forCam?.moment?.state, "missed", "Cam sees the result");
    assert.equal(forCam?.moment?.canSnap, false);
    assert.equal(await pastEvent(olli.token), undefined);
    ctx.db.prepare("INSERT INTO plan_moment_photos (id, plan_id, user_id, created_at) VALUES ('p9', ?, ?, ?)").run(plan.id, alex.user.id, START);
    const done = (await pastEvent(cam.token))?.moment;
    assert.equal(done?.state, "done");
    assert.equal(done?.photos.length, 1);
  });
});
