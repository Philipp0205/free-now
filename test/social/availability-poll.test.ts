import assert from "node:assert/strict";
import test from "node:test";
import { api, testEmail, withApp, type AppCtx } from "../http.js";

type Person = { token: string; user: { id: string } };
type Ctx = AppCtx;

const DAY = 86_400_000;
const opts = (...dates: Array<[string, string?]>) => dates.map(([date, time]) => ({ date, ...(time ? { time } : {}) }));

/** Alex makes the circle, Bea and Cam join, Olli is alone in another circle. Everyone in the circle has a push subscription. */
async function seed(ctx: Ctx) {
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
  ctx.sent.length = 0;
  return { alex, bea, cam, olli, circle };
}

const ask = (ctx: Ctx, token: string, circleId: string, body: unknown, status = 201) =>
  api(ctx, "POST", `/api/circles/${circleId}/availability-polls`, { token, body, status });

const polls = async (ctx: Ctx, token: string, circleId: string) =>
  (await api(ctx, "GET", `/api/plans?circle=${circleId}`, { token, status: 200 })).json.availabilityPolls as any[];

const vote = (ctx: Ctx, token: string, pollId: string, optionIds: unknown, status = 200) =>
  api(ctx, "PUT", `/api/availability-polls/${pollId}/votes`, { token, body: { optionIds }, status });

test("a member creates a poll with a title and options, and the creator sees it as theirs", async () => {
  await withApp(async (ctx) => {
    const { alex, bea, circle } = await seed(ctx);
    const res = await ask(ctx, alex.token, circle.id, { title: "Board games", options: opts(["2026-06-03", "19:00"], ["2026-06-04"]) });
    const poll = res.json.poll;
    assert.equal(poll.title, "Board games");
    assert.equal(poll.mine, true);
    assert.deepEqual(poll.options.map((o: any) => [o.date, o.time, o.count]), [["2026-06-03", "19:00", 0], ["2026-06-04", null, 0]]);
    const seen = (await polls(ctx, bea.token, circle.id))[0];
    assert.equal(seen.id, poll.id);
    assert.equal(seen.mine, false);
    const untitled = await ask(ctx, alex.token, circle.id, { options: opts(["2026-06-05"], ["2026-06-06"]) });
    assert.equal(untitled.json.poll.title, "");
  });
});

test("validation: 2 to 6 options, no duplicates, no past dates, title up to 60", async () => {
  await withApp(async (ctx) => {
    const { alex, circle } = await seed(ctx);
    const bad = (body: unknown) => ask(ctx, alex.token, circle.id, body, 400);
    await bad({ options: opts(["2026-06-03"]) });
    await bad({ options: [] });
    await bad({});
    await bad({ options: opts(...["03", "04", "05", "06", "07", "08", "09"].map((d) => [`2026-06-${d}`] as [string])) });
    await bad({ options: opts(["2026-06-03", "19:00"], ["2026-06-03", "19:00"]) });
    await bad({ options: opts(["2026-05-31"], ["2026-06-03"]) });
    await bad({ options: opts(["2026-02-30"], ["2026-06-03"]) });
    await bad({ options: opts(["2026-06-03", "25:00"], ["2026-06-04"]) });
    await bad({ title: "x".repeat(61), options: opts(["2026-06-03"], ["2026-06-04"]) });
    await ask(ctx, alex.token, circle.id, { title: "x".repeat(60), options: opts(["2026-06-01"], ["2026-06-03"]) });
    await ask(ctx, alex.token, circle.id, { options: opts(["2026-06-03", "19:00"], ["2026-06-03", "20:00"], ["2026-06-03"]) });
    await ask(ctx, alex.token, circle.id, { options: opts(["2026-06-03"], ["2026-06-04"], ["2026-06-05"], ["2026-06-06"], ["2026-06-07"], ["2026-06-08"]) });
    assert.equal(ctx.db.prepare("SELECT COUNT(*) AS n FROM availability_polls").get()?.n, 3);
  });
});

test("people vote on many options, change their vote, and the payload carries counts and voter names", async () => {
  await withApp(async (ctx) => {
    const { alex, bea, cam, circle } = await seed(ctx);
    const poll = (await ask(ctx, alex.token, circle.id, { options: opts(["2026-06-03"], ["2026-06-04"], ["2026-06-05"]) })).json.poll;
    const [a, b, c] = poll.options.map((o: any) => o.id);
    await vote(ctx, bea.token, poll.id, [a, b]);
    await vote(ctx, cam.token, poll.id, [b]);
    let seen = (await polls(ctx, alex.token, circle.id))[0];
    assert.deepEqual(seen.options.map((o: any) => o.count), [1, 2, 0]);
    assert.deepEqual(seen.options[1].voters.map((v: any) => v.name), ["Bea", "Cam"]);
    assert.equal(seen.options[0].mine, false);
    // Bea moves her second pick to the third, and votes twice for one option in the same request.
    await vote(ctx, bea.token, poll.id, [a, c, c]);
    seen = (await polls(ctx, bea.token, circle.id))[0];
    assert.deepEqual(seen.options.map((o: any) => [o.count, o.mine]), [[1, true], [1, false], [1, true]]);
    assert.deepEqual(seen.options[1].voters.map((v: any) => v.name), ["Cam"]);
    await vote(ctx, bea.token, poll.id, []);
    seen = (await polls(ctx, bea.token, circle.id))[0];
    assert.deepEqual(seen.options.map((o: any) => o.count), [0, 1, 0]);
  });
});

test("vote input is checked: option ids must be numbers of this poll", async () => {
  await withApp(async (ctx) => {
    const { alex, bea, circle } = await seed(ctx);
    const one = (await ask(ctx, alex.token, circle.id, { options: opts(["2026-06-03"], ["2026-06-04"]) })).json.poll;
    const two = (await ask(ctx, alex.token, circle.id, { options: opts(["2026-06-03"], ["2026-06-04"]) })).json.poll;
    await vote(ctx, bea.token, one.id, "nope", 400);
    await vote(ctx, bea.token, one.id, ["x"], 400);
    await vote(ctx, bea.token, one.id, [two.options[0].id], 400);
    await vote(ctx, bea.token, one.id, [99999], 400);
    await vote(ctx, bea.token, "not-an-id", [1], 404);
    assert.equal(ctx.db.prepare("SELECT COUNT(*) AS n FROM availability_poll_votes").get()?.n, 0);
  });
});

test("someone outside the circle cannot see, list, vote on or create a poll in it", async () => {
  await withApp(async (ctx) => {
    const { alex, olli, circle } = await seed(ctx);
    const poll = (await ask(ctx, alex.token, circle.id, { options: opts(["2026-06-03"], ["2026-06-04"]) })).json.poll;
    await api(ctx, "GET", `/api/plans?circle=${circle.id}`, { token: olli.token, status: 404 });
    const ownCircle = (await api(ctx, "GET", "/api/me", { token: olli.token, status: 200 })).json.circle.id;
    assert.deepEqual(await polls(ctx, olli.token, ownCircle), []);
    const all = (await api(ctx, "GET", "/api/plans?all=1", { token: olli.token, status: 200 })).json;
    assert.deepEqual(all.availabilityPolls, []);
    await vote(ctx, olli.token, poll.id, [poll.options[0].id], 404);
    await ask(ctx, olli.token, circle.id, { options: opts(["2026-06-03"], ["2026-06-04"]) }, 404);
    assert.equal(ctx.db.prepare("SELECT COUNT(*) AS n FROM availability_poll_votes").get()?.n, 0);
  });
});

test("only the creator can turn a poll into a plan; the plan and the poll close happen together", async () => {
  await withApp(async (ctx) => {
    const { alex, bea, olli, circle } = await seed(ctx);
    const poll = (await ask(ctx, alex.token, circle.id, { options: opts(["2026-06-03", "19:00"], ["2026-06-04"]) })).json.poll;
    const plan = (pollId: unknown, token = alex.token, status = 201, extra: Record<string, unknown> = {}) =>
      api(ctx, "POST", `/api/plans?circle=${circle.id}`, { token, body: { note: "Games", date: "2026-06-03", time: "19:00", pollId, ...extra }, status });
    await plan(poll.id, bea.token, 403);
    await plan(poll.id, olli.token, 404);
    await plan(7, alex.token, 400);
    await plan("not-an-id", alex.token, 404);
    assert.equal(ctx.db.prepare("SELECT COUNT(*) AS n FROM plans").get()?.n, 0);
    assert.equal((await polls(ctx, alex.token, circle.id)).length, 1, "a refused try leaves it open");
    // A plan that fails validation after the poll check leaves the poll open too.
    await plan(poll.id, alex.token, 400, { date: "2020-01-01" });
    assert.equal((await polls(ctx, alex.token, circle.id)).length, 1);
    const made = (await plan(poll.id)).json.plan;
    const row = ctx.db.prepare("SELECT closed_at, plan_id FROM availability_polls WHERE id = ?").get(poll.id) as any;
    assert.equal(row.plan_id, made.id);
    assert.ok(row.closed_at > 0);
    assert.deepEqual(await polls(ctx, alex.token, circle.id), []);
    assert.deepEqual(await polls(ctx, bea.token, circle.id), []);
    await vote(ctx, bea.token, poll.id, [poll.options[0].id], 410);
    await plan(poll.id, alex.token, 410);
  });
});

test("a poll only converts into a plan of its own circle, and a plan without pollId leaves polls alone", async () => {
  await withApp(async (ctx) => {
    const { alex, circle } = await seed(ctx);
    const other = (await api(ctx, "POST", "/api/circles", { token: alex.token, body: { name: "Second" }, status: 201 })).json.circle;
    const poll = (await ask(ctx, alex.token, circle.id, { options: opts(["2026-06-03"], ["2026-06-04"]) })).json.poll;
    const body = { note: "Games", date: "2026-06-03" };
    await api(ctx, "POST", `/api/plans?circle=${other.id}`, { token: alex.token, body: { ...body, pollId: poll.id }, status: 400 });
    await api(ctx, "POST", `/api/plans?circle=${circle.id}`, { token: alex.token, body, status: 201 });
    assert.equal((await polls(ctx, alex.token, circle.id)).length, 1);
  });
});

test("a poll hides after the end of its last option day", async () => {
  await withApp(async (ctx) => {
    const { alex, bea, circle } = await seed(ctx);
    const poll = (await ask(ctx, alex.token, circle.id, { options: opts(["2026-06-01"], ["2026-06-03"]) })).json.poll;
    ctx.advance(2 * DAY);
    assert.equal((await polls(ctx, bea.token, circle.id)).length, 1, "still open on its last day (2026-06-03)");
    ctx.advance(DAY);
    assert.deepEqual(await polls(ctx, bea.token, circle.id), []);
    await vote(ctx, bea.token, poll.id, [poll.options[0].id], 410);
    await api(ctx, "POST", `/api/plans?circle=${circle.id}`, { token: alex.token, body: { note: "Late", date: "2026-06-04", pollId: poll.id }, status: 410 });
  });
});

test("one push goes to the other members, never the creator, and the alert row is made too", async () => {
  await withApp(async (ctx) => {
    const { alex, circle } = await seed(ctx);
    const poll = (await ask(ctx, alex.token, circle.id, { title: "Board games", options: opts(["2026-06-03"], ["2026-06-04"]) })).json.poll;
    assert.equal(ctx.sent.length, 2);
    for (const payload of ctx.sent) {
      assert.equal(payload.title, "Alex asks when you're free");
      assert.equal(payload.body, "Board games");
    }
    const alerts = ctx.db.prepare("SELECT u.name FROM notifications n JOIN users u ON u.id = n.user_id WHERE n.kind = 'availability-poll' AND n.ref_id = ? ORDER BY u.name").all(poll.id) as any[];
    assert.deepEqual(alerts.map((row) => row.name), ["Bea", "Cam"]);
    ctx.sent.length = 0;
    await ask(ctx, alex.token, circle.id, { options: opts(["2026-06-03"], ["2026-06-04"]) });
    assert.deepEqual(ctx.sent.map((p) => p.body), ["Pick the days that work", "Pick the days that work"]);
  });
});

test("a member who leaves takes their polls and votes with them", async () => {
  await withApp(async (ctx) => {
    const { alex, bea, cam, circle } = await seed(ctx);
    const mine = (await ask(ctx, bea.token, circle.id, { options: opts(["2026-06-03"], ["2026-06-04"]) })).json.poll;
    const alexs = (await ask(ctx, alex.token, circle.id, { options: opts(["2026-06-03"], ["2026-06-04"]) })).json.poll;
    await vote(ctx, bea.token, alexs.id, [alexs.options[0].id]);
    await api(ctx, "POST", `/api/circles/leave?circle=${circle.id}`, { token: bea.token, status: 200 });
    const seen = await polls(ctx, cam.token, circle.id);
    assert.deepEqual(seen.map((p) => p.id), [alexs.id]);
    assert.equal(seen[0].options[0].count, 0);
    assert.equal(ctx.db.prepare("SELECT COUNT(*) AS n FROM availability_polls WHERE id = ?").get(mine.id)?.n, 0);
  });
});

test("a refused poll sends nothing", async () => {
  await withApp(async (ctx) => {
    const { alex, circle } = await seed(ctx);
    await ask(ctx, alex.token, circle.id, { options: opts(["2026-06-03"]) }, 400);
    assert.equal(ctx.sent.length, 0);
  });
});

test("a plan made from a poll can repeat: the poll closes and the plan keeps its rule", async () => {
  await withApp(async (ctx) => {
    const { alex, circle } = await seed(ctx);
    const poll = (await ask(ctx, alex.token, circle.id, { options: opts(["2026-06-03", "19:00"], ["2026-06-04"]) })).json.poll;
    const made = (await api(ctx, "POST", `/api/plans?circle=${circle.id}`, {
      token: alex.token,
      body: { note: "Games", date: "2026-06-03", time: "19:00", pollId: poll.id, recurrence: { freq: "weekly", interval: 2, byDay: [3] } },
      status: 201,
    })).json.plan;
    assert.deepEqual(made.recurrence, { freq: "weekly", interval: 2, start: "2026-06-03", byDay: [3] });
    assert.equal((ctx.db.prepare("SELECT plan_id FROM availability_polls WHERE id = ?").get(poll.id) as { plan_id: string }).plan_id, made.id);
    assert.deepEqual(await polls(ctx, alex.token, circle.id), []);
  });
});
