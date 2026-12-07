import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { DatabaseSync } from "node:sqlite";
import { type Mailer, stubMailer } from "../../src/app-kit/mailer.ts";
import { sendInstallReminders } from "../../src/accounts/install-reminder.js";
import { platformFromUserAgent } from "../../src/accounts/platform.js";
import { insertUser, openDb } from "../../src/db.js";
import { api, testEmail, withApp } from "../http.js";

const HOUR = 60 * 60 * 1000;
const NOW = Date.parse("2026-06-01T12:00:00.000Z");
const BASE = "https://example.test";

function addUser(db: DatabaseSync, id: string, createdAt: number, extra = ""): void {
  insertUser(db, { id, name: `Fake ${id}`, token_hash: `hash-${id}`, buzz_token: `buzz-${id}`, created_at: createdAt });
  db.prepare(`UPDATE users SET email = ?${extra} WHERE id = ?`).run(`${id}@example.test`, id);
}

function sweep(db: DatabaseSync, mailer: Mailer | undefined, now = NOW): Promise<number> {
  return sendInstallReminders({ db, mailer, now, baseUrl: BASE });
}

test("platformFromUserAgent", () => {
  assert.equal(platformFromUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)"), "ios");
  assert.equal(platformFromUserAgent("Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)"), "ios");
  assert.equal(platformFromUserAgent("Mozilla/5.0 (iPod touch; CPU iPhone OS 15_0)"), "ios");
  assert.equal(platformFromUserAgent("Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/120"), "android");
  assert.equal(platformFromUserAgent("Mozilla/5.0 (Windows NT 10.0) Chrome/120"), "desktop");
  assert.equal(platformFromUserAgent(undefined), "desktop");
  assert.equal(platformFromUserAgent(""), "desktop");
});

test("the migration marks existing users so they are never mailed, and leaves later users open", () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "install-reminder-")), "old.db");
  const first = openDb(file);
  addUser(first, "old", NOW - 2 * HOUR);
  first.exec("ALTER TABLE users DROP COLUMN install_reminder_sent_at");
  first.close();
  const db = openDb(file);
  addUser(db, "fresh", NOW - 2 * HOUR);
  const read = (id: string) =>
    (db.prepare("SELECT install_reminder_sent_at AS v FROM users WHERE id = ?").get(id) as { v: number | null }).v;
  assert.equal(read("old"), 0);
  assert.equal(read("fresh"), null);
  db.close();
  fs.rmSync(path.dirname(file), { recursive: true, force: true });
});

test("sweep mails each non-installed user once with their platform's steps", async () => {
  const db = openDb(":memory:");
  const mailer = stubMailer();
  addUser(db, "ios", NOW - 2 * HOUR);
  addUser(db, "android", NOW - 2 * HOUR);
  addUser(db, "desk", NOW - 2 * HOUR);
  db.prepare("UPDATE users SET install_platform = 'ios' WHERE id = 'ios'").run();
  db.prepare("UPDATE users SET install_platform = 'android' WHERE id = 'android'").run();
  assert.equal(await sweep(db, mailer), 3);
  assert.equal(mailer.sent.length, 3);
  const body = (to: string) => mailer.sent.find((m) => m.to === to)!;
  assert.match(body("ios@example.test").text, /Safari/);
  assert.match(body("ios@example.test").text, /Add to Home Screen/);
  assert.match(body("android@example.test").text, /Chrome/);
  assert.match(body("desk@example.test").text, /address bar/);
  for (const m of mailer.sent) {
    assert.equal(m.subject, "Install Spontaco to get notifications");
    assert.ok(m.text.includes(BASE) && m.html.includes(BASE));
    assert.match(m.text, /only work when the app is installed/);
    assert.ok(!/\u2014/.test(m.text + m.html));
  }
  assert.equal(await sweep(db, mailer), 0);
  assert.equal(mailer.sent.length, 3);
  db.close();
});

test("sweep skips installed, too new, too old, pre-migration users and users with no email", async () => {
  const db = openDb(":memory:");
  const mailer = stubMailer();
  addUser(db, "installed", NOW - 2 * HOUR, ", standalone_at = 5");
  addUser(db, "new", NOW - 30 * 60_000);
  addUser(db, "old", NOW - 25 * HOUR);
  addUser(db, "premigration", NOW - 2 * HOUR, ", install_reminder_sent_at = 0");
  addUser(db, "noemail", NOW - 2 * HOUR, "");
  db.prepare("UPDATE users SET email = NULL WHERE id = 'noemail'").run();
  assert.equal(await sweep(db, mailer), 0);
  assert.equal(mailer.sent.length, 0);
  assert.equal(await sweep(db, mailer, NOW + HOUR), 1);
  assert.deepEqual(mailer.sent.map((m) => m.to), ["new@example.test"]);
  db.close();
});

test("with no mailer nothing is sent or claimed", async () => {
  const db = openDb(":memory:");
  addUser(db, "a", NOW - 2 * HOUR);
  assert.equal(await sweep(db, undefined), 0);
  const row = db.prepare("SELECT install_reminder_sent_at AS v FROM users WHERE id = 'a'").get() as { v: number | null };
  assert.equal(row.v, null);
  db.close();
});

test("a failing send is released, retried by the next sweep, and sent once", async () => {
  const db = openDb(":memory:");
  const sent: string[] = [];
  let fail = true;
  const mailer: Mailer = {
    async send(message) {
      if (fail) throw new Error("provider down");
      sent.push(message.to);
    },
  };
  addUser(db, "a", NOW - 2 * HOUR);
  addUser(db, "b", NOW - 2 * HOUR);
  assert.equal(await sweep(db, mailer), 0);
  fail = false;
  assert.equal(await sweep(db, mailer), 2);
  assert.equal(await sweep(db, mailer), 0);
  assert.deepEqual(sent.sort(), ["a@example.test", "b@example.test"]);
  db.close();
});

test("two sweeps at once send one mail", async () => {
  const db = openDb(":memory:");
  const mailer = stubMailer();
  addUser(db, "a", NOW - 2 * HOUR);
  const counts = await Promise.all([sweep(db, mailer), sweep(db, mailer)]);
  assert.equal(counts[0] + counts[1], 1);
  assert.equal(mailer.sent.length, 1);
  db.close();
});

test("signup stores the platform from the user-agent and /api/me/display refreshes it", async () => {
  await withApp(async (ctx) => {
    const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Safari/604.1";
    const response = await fetch(`http://127.0.0.1:${ctx.port}/api/auth/start`, {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": iphone },
      body: JSON.stringify({ name: "Fake Ada", email: testEmail() }),
    });
    assert.equal(response.status, 201);
    const { token, user } = (await response.json()) as { token: string; user: { id: string } };
    const platform = () =>
      (ctx.db.prepare("SELECT install_platform AS p FROM users WHERE id = ?").get(user.id) as { p: string }).p;
    assert.equal(platform(), "ios");
    const android = "Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/120";
    const display = await fetch(`http://127.0.0.1:${ctx.port}/api/me/display`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}`, "user-agent": android },
      body: JSON.stringify({ standalone: false }),
    });
    assert.equal(display.status, 204);
    assert.equal(platform(), "android");
    await api(ctx, "GET", "/api/me", { token, status: 200 });
  });
});
