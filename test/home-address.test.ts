import assert from "node:assert/strict";
import test from "node:test";
import { api, withApp, testEmail } from "./http.js";

test("home addresses are optional and visible only to circle members", async () => {
  await withApp(async ({ port }) => {
    const owner = (await api(port, "POST", "/api/auth/start", {
      body: { email: testEmail(), name: "Avery" },
      status: 201,
    }));
    const { circle } = await api(port, "POST", "/api/circles", {
      token: owner.token,
      body: { name: "Friends" },
      status: 201,
    });
    const friend = (await api(port, "POST", "/api/auth/start", {
      body: { email: testEmail(), name: "Bea", code: circle.inviteCode },
      status: 201,
    }));
    const stranger = (await api(port, "POST", "/api/auth/start", {
      body: { email: testEmail(), name: "Sam" },
      status: 201,
    }));
    await api(port, "POST", "/api/circles", {
      token: stranger.token,
      body: { name: "Elsewhere" },
      status: 201,
    });

    assert.equal((await api(port, "GET", "/api/me", { token: owner.token, status: 200 })).user.homeAddress, null);
    const saved = await api(port, "PATCH", "/api/me", {
      token: owner.token,
      body: { homeAddress: "  4 Sample Street, Berlin  " },
      status: 200,
    });
    assert.equal(saved.user.homeAddress, "4 Sample Street, Berlin");

    const friendMe = await api(port, "GET", "/api/me", { token: friend.token, status: 200 });
    assert.equal(friendMe.circle.members.find((member: { id: string }) => member.id === owner.user.id).homeAddress, "4 Sample Street, Berlin");
    const strangerMe = await api(port, "GET", "/api/me", { token: stranger.token, status: 200 });
    assert.equal(strangerMe.circle.members.some((member: { id: string }) => member.id === owner.user.id), false);
    assert.doesNotMatch(JSON.stringify(strangerMe), /4 Sample Street/);

    await api(port, "PATCH", "/api/me", {
      token: owner.token,
      body: { homeAddress: "x".repeat(201) },
      status: 400,
    });
    await api(port, "PATCH", "/api/me", {
      token: owner.token,
      body: { homeAddress: 42 },
      status: 400,
    });

    const plan = (await api(port, "POST", `/api/plans?circle=${circle.id}`, {
      token: owner.token,
      body: { note: "Dinner", date: "2026-06-02", time: "19:00" },
      status: 201,
    })).plan;
    const { shareId } = await api(port, "POST", `/api/plans/${plan.id}/share`, {
      token: owner.token,
      status: 200,
    });
    const shared = await api(port, "GET", `/api/plans/share/${shareId}`, { status: 200 });
    assert.doesNotMatch(JSON.stringify(shared), /4 Sample Street/);
    const feed = await api(port, "POST", "/api/me/calendar-feed", {
      token: owner.token,
      body: {},
      status: 201,
    });
    const calendar = await fetch(feed.url);
    assert.doesNotMatch(await calendar.text(), /4 Sample Street/);

    const removed = await api(port, "PATCH", "/api/me", {
      token: owner.token,
      body: { homeAddress: "" },
      status: 200,
    });
    assert.equal(removed.user.homeAddress, null);
    const afterRemoval = await api(port, "GET", "/api/me", { token: friend.token, status: 200 });
    assert.equal(afterRemoval.circle.members.find((member: { id: string }) => member.id === owner.user.id).homeAddress, null);
  });
});
