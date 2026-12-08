import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { openDb } from "../../src/db.js";
import { api, withApp, testEmail } from "../http.js";

async function host(port: number) {
  const alex = await api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name: "Alex" }, status: 201 });
  await api(port, "POST", "/api/circles", { token: alex.token, body: { name: "friends" }, status: 201 });
  return alex;
}

test("a create without a category classifies the title", async () => {
  await withApp(async ({ port }) => {
    const alex = await host(port);
    const made = await api(port, "POST", "/api/plans", { token: alex.token, body: { note: "Sushi night" }, status: 201 });
    assert.equal(made.plan.category, "food");
    assert.equal(made.plan.categoryManual, false);
    const plain = await api(port, "POST", "/api/plans", { token: alex.token, body: { note: "Meeting" }, status: 201 });
    assert.equal(plain.plan.category, "other");
  });
});

test("a create with a category stores it as manual", async () => {
  await withApp(async ({ port }) => {
    const alex = await host(port);
    const made = await api(port, "POST", "/api/plans", { token: alex.token, body: { note: "Sushi night", category: "party" }, status: 201 });
    assert.equal(made.plan.category, "party");
    assert.equal(made.plan.categoryManual, true);
  });
});

test("an edit of the title reclassifies an auto category", async () => {
  await withApp(async ({ port }) => {
    const alex = await host(port);
    const made = await api(port, "POST", "/api/plans", { token: alex.token, body: { note: "Sushi night" }, status: 201 });
    const edited = await api(port, "PATCH", `/api/plans/${made.plan.id}`, { token: alex.token, body: { note: "Kino" }, status: 200 });
    assert.equal(edited.plan.category, "culture");
  });
});

test("an edit keeps a manual category", async () => {
  await withApp(async ({ port }) => {
    const alex = await host(port);
    const made = await api(port, "POST", "/api/plans", { token: alex.token, body: { note: "Sushi night", category: "games" }, status: 201 });
    const edited = await api(port, "PATCH", `/api/plans/${made.plan.id}`, { token: alex.token, body: { note: "Kino" }, status: 200 });
    assert.equal(edited.plan.category, "games");
    assert.equal(edited.plan.categoryManual, true);
  });
});

test("category auto or null on edit resets to a classified value", async () => {
  await withApp(async ({ port }) => {
    const alex = await host(port);
    const made = await api(port, "POST", "/api/plans", { token: alex.token, body: { note: "Kino", category: "games" }, status: 201 });
    const reset = await api(port, "PATCH", `/api/plans/${made.plan.id}`, { token: alex.token, body: { category: "auto" }, status: 200 });
    assert.equal(reset.plan.category, "culture");
    assert.equal(reset.plan.categoryManual, false);
    const picked = await api(port, "PATCH", `/api/plans/${made.plan.id}`, { token: alex.token, body: { category: "sport" }, status: 200 });
    assert.equal(picked.plan.category, "sport");
    const nulled = await api(port, "PATCH", `/api/plans/${made.plan.id}`, { token: alex.token, body: { category: null }, status: 200 });
    assert.equal(nulled.plan.category, "culture");
    assert.equal(nulled.plan.categoryManual, false);
  });
});

test("an unknown category is a 400 on create and edit", async () => {
  await withApp(async ({ port }) => {
    const alex = await host(port);
    await api(port, "POST", "/api/plans", { token: alex.token, body: { note: "Kino", category: "nope" }, status: 400 });
    const made = await api(port, "POST", "/api/plans", { token: alex.token, body: { note: "Kino" }, status: 201 });
    await api(port, "PATCH", `/api/plans/${made.plan.id}`, { token: alex.token, body: { category: 7 }, status: 400 });
  });
});

test("the migration backfills plans with a NULL category once and leaves manual ones", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hangry-category-"));
  try {
    const file = path.join(dir, "app.db");
    const first = openDb(file);
    first.exec("PRAGMA foreign_keys = OFF");
    const add = first.prepare(
      "INSERT INTO plans (id, circle_id, creator_id, note, for_date, created_at, category, category_manual) VALUES (?, 'c', 'u', ?, '2030-01-01', 1, ?, ?)",
    );
    add.run("p1", "Pizza", null, 0);
    add.run("p2", "Meeting", null, 0);
    add.run("p3", "Pizza", "party", 1);
    first.close();
    const db = openDb(file);
    const read = (id: string) => db.prepare("SELECT category, category_manual FROM plans WHERE id = ?").get(id) as { category: string; category_manual: number };
    assert.equal(read("p1").category, "food");
    assert.equal(read("p2").category, "other");
    assert.deepEqual({ ...read("p3") }, { category: "party", category_manual: 1 });
    db.prepare("UPDATE plans SET category = 'sport' WHERE id = 'p1'").run();
    db.close();
    const again = openDb(file);
    assert.equal((again.prepare("SELECT category FROM plans WHERE id = 'p1'").get() as { category: string }).category, "sport");
    again.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
