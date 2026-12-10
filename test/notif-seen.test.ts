import assert from "node:assert/strict";
import test from "node:test";
import { api, withApp, type AppCtx, testEmail } from "./http.js";

type Person = { token: string; user: { id: string } };

async function signUp(ctx: AppCtx, name: string, code?: string): Promise<Person> {
  const { json } = await api(ctx, "POST", "/api/auth/start", { body: code ? { name, email: testEmail(), code } : { name, email: testEmail() }, status: 201 });
  return json;
}

async function newCircle(ctx: AppCtx, token: string, name: string) {
  const { json } = await api(ctx, "POST", "/api/circles", { token, body: { name }, status: 201 });
  return json.circle as { id: string; inviteCode: string };
}

async function listed(ctx: AppCtx, token: string, circleId?: string) {
  const query = circleId ? `?circle=${circleId}` : "";
  const { json } = await api(ctx, "GET", `/api/notifications${query}`, { token, status: 200 });
  return json as { notifications: Array<{ kind: string }>; unreadByCircle: Record<string, number> };
}

const markRead = (ctx: AppCtx, token: string, circleId: string) =>
  api(ctx, "POST", `/api/notifications/read?circle=${circleId}`, { token, body: {}, status: 204 });

test("seen alerts of every kind leave GET /api/notifications; others and new alerts are untouched", async () => {
  await withApp(async (ctx) => {
    const alex = await signUp(ctx, "Alex");
    const home = await newCircle(ctx, alex.token, "Home");
    const uni = await newCircle(ctx, alex.token, "Uni");
    const bea = await signUp(ctx, "Bea", home.inviteCode);
    await api(ctx, "POST", "/api/circles/join", { token: bea.token, body: { code: uni.inviteCode }, status: 200 });
    for (const circle of [home, uni]) {
      await api(ctx, "POST", `/api/plans?circle=${circle.id}`, { token: alex.token, body: { note: "Pizza" }, status: 201 });
      await api(ctx, "POST", `/api/socials?circle=${circle.id}`, { token: alex.token, body: { note: "Coffee" }, status: 201 });
    }
    await api(ctx, "POST", `/api/circles/chat?circle=${home.id}`, { token: alex.token, body: { text: "hi" }, status: 201 });

    const before = await listed(ctx, bea.token, home.id);
    const kinds = new Set(before.notifications.map((note) => note.kind));
    assert.ok(kinds.size >= 2, `several kinds listed: ${[...kinds].join(",")}`);
    const uniBefore = await listed(ctx, bea.token, uni.id);
    const alexBefore = await listed(ctx, alex.token, home.id);

    await markRead(ctx, bea.token, home.id);
    const after = await listed(ctx, bea.token, home.id);
    assert.deepEqual(after.notifications, []);
    assert.equal(after.unreadByCircle[home.id] ?? 0, 0);
    const uniAfter = await listed(ctx, bea.token, uni.id);
    assert.deepEqual(uniAfter.notifications, uniBefore.notifications, "the other circle is untouched");
    assert.equal(uniAfter.unreadByCircle[uni.id], uniBefore.unreadByCircle[uni.id]);
    assert.deepEqual(await listed(ctx, alex.token, home.id), alexBefore, "other users are untouched");

    await markRead(ctx, bea.token, home.id);
    assert.deepEqual((await listed(ctx, bea.token, home.id)).notifications, [], "a second read changes nothing");

    const cam = await signUp(ctx, "Cam");
    const outsider = await api(ctx, "POST", `/api/notifications/read?circle=${home.id}`, { token: cam.token, body: {} });
    assert.equal(outsider.status, 404);

    await api(ctx, "POST", `/api/plans?circle=${home.id}`, { token: alex.token, body: { note: "Later" }, status: 201 });
    const fresh = await listed(ctx, bea.token, home.id);
    assert.equal(fresh.notifications.length, 1);
    assert.equal(fresh.unreadByCircle[home.id], 1);
  });
});

test("POST /api/notifications/:id/read marks one row, only the caller's, idempotently", async () => {
  await withApp(async (ctx) => {
    const alex = await signUp(ctx, "Alex");
    const home = await newCircle(ctx, alex.token, "Home");
    const bea = await signUp(ctx, "Bea", home.inviteCode);
    const cam = await signUp(ctx, "Cam", home.inviteCode);
    // Start clean: joining alerts are not what this test is about.
    for (const person of [alex, bea, cam]) await markRead(ctx, person.token, home.id);
    await api(ctx, "POST", `/api/plans?circle=${home.id}`, { token: alex.token, body: { note: "Pizza" }, status: 201 });
    await api(ctx, "POST", `/api/socials?circle=${home.id}`, { token: alex.token, body: { note: "Coffee" }, status: 201 });
    const withIds = async (token: string) => {
      const { json } = await api(ctx, "GET", `/api/notifications?circle=${home.id}`, { token, status: 200 });
      return json as { notifications: Array<{ id: string }>; unreadByCircle: Record<string, number> };
    };
    const beaBefore = await withIds(bea.token);
    assert.equal(beaBefore.notifications.length, 2);
    assert.equal(beaBefore.unreadByCircle[home.id], 2);
    const [first, second] = beaBefore.notifications;

    await api(ctx, "POST", `/api/notifications/${first.id}/read`, { token: cam.token, body: {}, status: 404 });
    assert.equal((await withIds(bea.token)).notifications.length, 2, "another user's call changes nothing");

    await api(ctx, "POST", `/api/notifications/${first.id}/read`, { token: bea.token, body: {}, status: 204 });
    await api(ctx, "POST", `/api/notifications/${first.id}/read`, { token: bea.token, body: {}, status: 204 });
    const after = await withIds(bea.token);
    assert.deepEqual(after.notifications.map((n) => n.id), [second.id]);
    assert.equal(after.unreadByCircle[home.id], 1);
    assert.equal((await withIds(cam.token)).notifications.length, 2, "other users keep theirs");

    await api(ctx, "POST", "/api/notifications/missing-id/read", { token: bea.token, body: {}, status: 404 });
  });
});
