import assert from "node:assert/strict";
import test from "node:test";
import { shareCalendar } from "../../src/calendar/shares.js";
import { api, testEmail, withApp } from "../http.js";

test("email shares have independent revocable feed links and are private to the owner", async () => {
  await withApp(async ({ port, mail, db }) => {
    const owner = await api(port, "POST", "/api/auth/start", { body: { name: "Hana", email: testEmail() }, status: 201 });
    const stranger = await api(port, "POST", "/api/auth/start", { body: { name: "Finn", email: testEmail() }, status: 201 });
    await api(port, "POST", "/api/circles", { token: owner.token, body: { name: "Friends" }, status: 201 });
    await api(port, "POST", "/api/plans", { token: owner.token, body: { note: "Shared dinner", date: "2026-06-02", time: "19:00" }, status: 201 });
    const main = await api(port, "POST", "/api/me/calendar-feed", { token: owner.token, body: {}, status: 201 });
    const before = mail.length;
    const first = await api(port, "POST", "/api/me/calendar-shares", { token: owner.token, body: { email: " FIRST@example.test " }, status: 201 });
    const second = await api(port, "POST", "/api/me/calendar-shares", { token: owner.token, body: { email: "second@example.test" }, status: 201 });
    assert.equal(mail.length, before + 2);
    assert.equal(mail[before].to, "first@example.test");
    const url1 = mail[before].text.match(/https?:\/\/\S+\/cal\/\S+\.ics/)?.[0];
    const url2 = mail[before + 1].text.match(/https?:\/\/\S+\/cal\/\S+\.ics/)?.[0];
    assert.ok(url1 && url2);
    assert.ok(url1 !== url2 && url1 !== main.url && url2 !== main.url, "each link is distinct");
    assert.ok(!mail[before].text.includes(main.url), "owner link stays private");
    const list = await api(port, "GET", "/api/me/calendar-shares", { token: owner.token, status: 200 });
    assert.equal(list.shares.length, 2);
    assert.ok(!JSON.stringify(list).includes(url1));
    const stored = JSON.stringify(db.prepare("SELECT * FROM calendar_feed_shares").all());
    assert.ok(!stored.includes(new URL(url1).pathname.split("/").pop()!.replace(".ics", "")), "only token hashes are stored");
    assert.equal((await api(port, "GET", "/api/me/calendar-shares", { token: stranger.token, status: 200 })).shares.length, 0);
    await api(port, "DELETE", `/api/me/calendar-shares/${first.shares[0].id}`, { token: stranger.token, status: 404 });
    const firstFeed = await fetch(url1);
    assert.equal(firstFeed.status, 200);
    assert.ok((await firstFeed.text()).includes("Shared dinner"));
    await api(port, "DELETE", `/api/me/calendar-shares/${first.shares[0].id}`, { token: owner.token, status: 204 });
    assert.equal((await fetch(url1)).status, 404);
    assert.equal((await fetch(url2)).status, 200);
    assert.equal((await fetch(main.url)).status, 200);
    await api(port, "DELETE", "/api/me/calendar-feed", { token: owner.token, status: 204 });
    assert.equal((await fetch(url2)).status, 200, "owner feed is independent");
    assert.equal(second.shares.length, 2);
  });
});

test("shares validate addresses, reject duplicates and rate-limit sends", async () => {
  await withApp(async ({ port, mail, advance }) => {
    const owner = await api(port, "POST", "/api/auth/start", { body: { name: "Hana", email: testEmail() }, status: 201 });
    const before = mail.length;
    await api(port, "POST", "/api/me/calendar-shares", { token: owner.token, body: { email: "bad" }, status: 400 });
    await api(port, "POST", "/api/me/calendar-shares", { token: owner.token, body: { email: "friend@example.test" }, status: 201 });
    await api(port, "POST", "/api/me/calendar-shares", { token: owner.token, body: { email: "FRIEND@example.test" }, status: 409 });
    for (const email of ["a@example.test", "b@example.test"]) {
      await api(port, "POST", "/api/me/calendar-shares", { token: owner.token, body: { email }, status: 201 });
    }
    await api(port, "POST", "/api/me/calendar-shares", { token: owner.token, body: { email: "c@example.test" }, status: 429 });
    assert.equal(mail.length, before + 3);
    advance(60 * 60_000);
    await api(port, "POST", "/api/me/calendar-shares", { token: owner.token, body: { email: "c@example.test" }, status: 201 });
  });
});

test("failed or unavailable mail leaves no working share", async () => {
  await withApp(async ({ port, db }) => {
    const owner = await api(port, "POST", "/api/auth/start", { body: { name: "Hana", email: testEmail() }, status: 201 });
    await assert.rejects(shareCalendar(db, undefined, owner.user.id, "x@example.test", "http://localhost", 1), { status: 503 });
    await assert.rejects(shareCalendar(db, { async send() { throw new Error("failed"); } }, owner.user.id, "x@example.test", "http://localhost", 1), { status: 503 });
    assert.equal((await api(port, "GET", "/api/me/calendar-shares", { token: owner.token, status: 200 })).shares.length, 0);
  });
});
