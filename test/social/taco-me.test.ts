import assert from "node:assert/strict";
import test from "node:test";
import { START, api, testEmail, withApp } from "../http.js";

test("GET /api/me returns the viewer's own taco, counting a join to an event that has started", async () => {
  await withApp(async ({ port, db }) => {
    const ana = await api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name: "Ana" }, status: 201 });
    const created = await api(port, "POST", "/api/circles", { token: ana.token, body: { name: "friends" }, status: 201 });
    const ben = await api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name: "Ben", code: created.circle.inviteCode }, status: 201 });
    const before = await api(port, "GET", "/api/me", { token: ben.token, status: 200 });
    assert.deepEqual(before.taco, {
      points: 0, level: 0, name: "Empty shell", next: { name: "Meat", at: 3 }, pointsToNext: 3, progress: 0,
      expiringSoon: 0,
      windowDays: 60,
      rules: {
        levels: [
          { level: 0, name: "Empty shell", at: 0 }, { level: 1, name: "Meat", at: 3 }, { level: 2, name: "Lettuce", at: 8 },
          { level: 3, name: "Cheese", at: 15 }, { level: 4, name: "Tomato", at: 30 }, { level: 5, name: "Salsa", at: 60 },
          { level: 6, name: "Fully loaded", at: 120 },
        ],
        join: 1, host: 3, hostBonusPerGuest: 1, hostBonusCap: 5, windowDays: 60,
      },
    });

    const anaId = (await api(port, "GET", "/api/me", { token: ana.token, status: 200 })).user.id;
    const benId = before.user.id;
    for (const id of ["p1", "p2", "p3"]) {
      db.prepare("INSERT INTO plans (id, circle_id, creator_id, note, for_date, created_at) VALUES (?, ?, ?, 'x', '2026-05-31', ?)").run(id, created.circle.id, anaId, START);
      db.prepare("INSERT INTO plan_joins (plan_id, user_id, joined_at, reply) VALUES (?, ?, ?, 'coming')").run(id, benId, START);
    }
    const after = await api(port, "GET", "/api/me", { token: ben.token, status: 200 });
    assert.equal(after.taco.points, 3);
    assert.equal(after.taco.level, 1);
    assert.equal(after.taco.name, "Meat");
    assert.equal(after.taco.pointsToNext, 5);

    const host = await api(port, "GET", "/api/me", { token: ana.token, status: 200 });
    assert.equal(host.taco.points, 12, "the host's own points (3 + 1 per guest, three plans), not ben's");
    const members = new Map<string, { taco: { level: number; name: string } }>(host.circle.members.map((m: { id: string; taco: { level: number; name: string } }) => [m.id, m]));
    assert.deepEqual(members.get(benId)?.taco, { level: 1, name: "Meat" });
  });
});
