import assert from "node:assert/strict";
import test from "node:test";
import { api, withApp, type AppCtx, testEmail } from "../http.js";

type Person = { token: string; user: { id: string; name: string } };
type Note = { id: string; body: string; readAt: number | null };

async function signUp(ctx: AppCtx, name: string, code?: string): Promise<Person> {
  const { json } = await api(ctx, "POST", "/api/auth/start", { body: code ? { name, email: testEmail(), code } : { name, email: testEmail() }, status: 201 });
  return json;
}

async function list(ctx: AppCtx, token: string, query: string): Promise<Note[]> {
  const { json } = await api(ctx, "GET", `/api/notifications${query}`, { token });
  return json.notifications;
}

test("?earlier=1 lists read and dismissed alerts of this circle only, the default list stays unread only", async () => {
  await withApp(async (ctx) => {
    const alex = await signUp(ctx, "Alex");
    const home = (await api(ctx, "POST", "/api/circles", { token: alex.token, body: { name: "Home" }, status: 201 })).json.circle;
    const uni = (await api(ctx, "POST", "/api/circles", { token: alex.token, body: { name: "Uni" }, status: 201 })).json.circle;
    const bea = await signUp(ctx, "Bea", home.inviteCode);
    await api(ctx, "POST", "/api/circles/join", { token: bea.token, body: { code: uni.inviteCode }, status: 200 });
    await api(ctx, "POST", `/api/notifications/read?circle=${home.id}`, { token: alex.token, status: 204 });
    await api(ctx, "POST", `/api/notifications/read?circle=${home.id}`, { token: bea.token, status: 204 });
    await api(ctx, "POST", `/api/notifications/read?circle=${uni.id}`, { token: bea.token, status: 204 });
    assert.deepEqual(await list(ctx, bea.token, `?circle=${home.id}&earlier=1`).then((rows) => rows.every((r) => r.readAt)), true);

    const post = (note: string, circleId: string) => api(ctx, "POST", `/api/plans?circle=${circleId}`, { token: alex.token, body: { note }, status: 201 });
    await post("Dismissed", home.id);
    await post("Read all", home.id);
    await post("Still unread", home.id);
    await post("Uni plan", uni.id);
    const unread = await list(ctx, bea.token, `?circle=${home.id}`);
    const dismissed = unread.find((note) => note.body.includes("Dismissed"))!;
    await api(ctx, "POST", `/api/notifications/${dismissed.id}/read`, { token: bea.token, status: 204 });
    const readAll = unread.find((note) => note.body.includes("Read all"))!;
    await api(ctx, "POST", `/api/notifications/${readAll.id}/read`, { token: bea.token, status: 204 });

    const bodies = (rows: Note[]) => rows.map((row) => row.body).join(" | ");
    const now = await list(ctx, bea.token, `?circle=${home.id}`);
    assert.equal(now.length, 1, bodies(now));
    assert.match(now[0].body, /Still unread/);
    assert.equal(now[0].readAt, null);

    const earlier = await list(ctx, bea.token, `?circle=${home.id}&earlier=1`);
    assert.ok(earlier.every((note) => note.readAt !== null));
    assert.ok(earlier.some((note) => note.id === dismissed.id));
    assert.ok(earlier.some((note) => note.id === readAll.id));
    assert.ok(!earlier.some((note) => note.body.includes("Still unread")), "unread is excluded");
    assert.ok(!earlier.some((note) => note.body.includes("Uni plan")), "another circle is excluded");

    // Alex's alerts are never in Bea's list.
    const alexEarlier = await list(ctx, alex.token, `?circle=${home.id}&earlier=1`);
    assert.ok(!alexEarlier.some((note) => note.id === dismissed.id));
    const created = earlier.map((note) => note.id);
    assert.equal(new Set(created).size, created.length);
  });
});
