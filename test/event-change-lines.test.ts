import assert from "node:assert/strict";
import test from "node:test";
import type { DatabaseSync } from "node:sqlite";
import { editLineText } from "../src/social/events.js";
import { api, testEmail, withApp } from "./http.js";

async function pair(port: number) {
  const alex = await api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name: "Alex" }, status: 201 });
  const created = await api(port, "POST", "/api/circles", { token: alex.token, body: { name: "friends" }, status: 201 });
  const bea = await api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name: "Bea", code: created.circle.inviteCode }, status: 201 });
  return { alex, bea };
}

const lines = (db: DatabaseSync, kind: string, refId: string): string[] =>
  (db.prepare(
    "SELECT m.body FROM messages m JOIN chats c ON c.id = m.chat_id WHERE c.kind = ? AND c.ref_id = ? AND m.kind = 'system' ORDER BY m.created_at, m.rowid",
  ).all(kind, refId) as Array<{ body: string }>).map((row) => row.body);

test("editLineText words each change and joins several into one line", () => {
  assert.equal(editLineText("Alex", [{ field: "moved", value: "Sat · 19:00" }]), "Alex moved it to Sat · 19:00");
  assert.equal(editLineText("Alex", [{ field: "place", value: "Lola's" }]), "Alex changed the place to Lola's");
  assert.equal(editLineText("Alex", [{ field: "place", value: "" }]), "Alex removed the place");
  assert.equal(editLineText("Alex", [{ field: "title", value: "Ramen" }]), "Alex renamed it to Ramen");
  assert.equal(editLineText("Alex", [{ field: "end", value: "22:00" }]), "Alex changed the end to 22:00");
  assert.equal(
    editLineText("Alex", [{ field: "moved", value: "Sat · 19:00" }, { field: "place", value: "Lola's" }]),
    "Alex moved it to Sat · 19:00 and changed the place to Lola's",
  );
  assert.equal(
    editLineText("Alex", [{ field: "title", value: "Ramen" }, { field: "moved", value: "Sat" }, { field: "place", value: "" }]),
    "Alex renamed it to Ramen, moved it to Sat and removed the place",
  );
  assert.equal(editLineText("Alex", []), "");
});

test("editPlan writes one system line per save, and none for a description edit", async () => {
  await withApp(async ({ port, db }) => {
    const { alex } = await pair(port);
    const made = await api(port, "POST", "/api/plans", { token: alex.token, body: { note: "Bouldering", date: "2026-06-02", time: "18:00" }, status: 201 });
    const id = made.plan.id;
    await api(port, "PATCH", `/api/plans/${id}`, { token: alex.token, body: { description: "Bring chalk" }, status: 200 });
    assert.deepEqual(lines(db, "plan", id), []);
    await api(port, "PATCH", `/api/plans/${id}`, { token: alex.token, body: { time: "19:00", place: "Lola's" }, status: 200 });
    const [line, ...rest] = lines(db, "plan", id);
    assert.equal(rest.length, 0);
    assert.match(line, /^Alex moved it to .* · 19:00 and changed the place to Lola's$/);
    await api(port, "PATCH", `/api/plans/${id}`, { token: alex.token, body: { place: "" }, status: 200 });
    await api(port, "PATCH", `/api/plans/${id}`, { token: alex.token, body: { note: "Climbing" }, status: 200 });
    assert.deepEqual(lines(db, "plan", id).slice(1), ["Alex removed the place", "Alex renamed it to Climbing"]);
  });
});

test("editSocial writes one system line per save, and none when nothing changed", async () => {
  await withApp(async ({ port, db }) => {
    const { alex } = await pair(port);
    const made = await api(port, "POST", "/api/socials", { token: alex.token, body: { note: "Pizza" }, status: 201 });
    const id = made.social.id;
    await api(port, "PATCH", `/api/socials/${id}`, { token: alex.token, body: { note: "Pizza" }, status: 200 });
    assert.deepEqual(lines(db, "social", id), []);
    await api(port, "PATCH", `/api/socials/${id}`, { token: alex.token, body: { note: "Burgers", place: "Lola's" }, status: 200 });
    assert.deepEqual(lines(db, "social", id), ["Alex renamed it to Burgers and changed the place to Lola's"]);
  });
});
