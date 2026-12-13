import assert from "node:assert/strict";
import test from "node:test";
import { api, testEmail, withApp } from "../http.js";

async function seed(port: number) {
  const ana = await api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name: "Ana" }, status: 201 });
  const created = await api(port, "POST", "/api/circles", { token: ana.token, body: { name: "friends" }, status: 201 });
  const ben = await api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name: "Ben", code: created.circle.inviteCode }, status: 201 });
  return { ana, ben };
}

test("a circle has the taco until an admin picks another mascot", async () => {
  await withApp(async ({ port }) => {
    const { ana } = await seed(port);
    assert.equal((await api(port, "GET", "/api/me", { token: ana.token, status: 200 })).circle.mascot, "taco");
    const set = await api(port, "PUT", "/api/circles/mascot", { token: ana.token, body: { mascot: "fox" }, status: 200 });
    assert.equal(set.circle.mascot, "fox");
    assert.equal((await api(port, "GET", "/api/me", { token: ana.token, status: 200 })).circle.mascot, "fox");
  });
});

test("a member who is not an admin gets 403 and the mascot stays", async () => {
  await withApp(async ({ port }) => {
    const { ana, ben } = await seed(port);
    await api(port, "PUT", "/api/circles/mascot", { token: ben.token, body: { mascot: "cat" }, status: 403 });
    assert.equal((await api(port, "GET", "/api/me", { token: ana.token, status: 200 })).circle.mascot, "taco");
  });
});

test("an unknown or missing mascot id is a 400", async () => {
  await withApp(async ({ port }) => {
    const { ana } = await seed(port);
    for (const body of [{ mascot: "dragon" }, { mascot: 7 }, {}]) {
      await api(port, "PUT", "/api/circles/mascot", { token: ana.token, body, status: 400 });
    }
    assert.equal((await api(port, "GET", "/api/me", { token: ana.token, status: 200 })).circle.mascot, "taco");
  });
});

test("an unknown stored mascot reads as the taco", async () => {
  await withApp(async ({ port, db }) => {
    const { ana } = await seed(port);
    db.prepare("UPDATE circles SET mascot = 'gone'").run();
    assert.equal((await api(port, "GET", "/api/me", { token: ana.token, status: 200 })).circle.mascot, "taco");
  });
});
