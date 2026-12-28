import assert from "node:assert/strict";
import test from "node:test";
import { api, withApp, testEmail } from "./http.js";

// Fake people only. The db is in memory.

type Person = { token: string; user: { id: string; name: string } };

async function setup(port: number) {
  const start = (name: string, code?: string): Promise<Person> => api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name, code }, status: 201 });
  const host = await start("Alex");
  const created = await api(port, "POST", "/api/circles", { token: host.token, body: { name: "friends" }, status: 201 });
  const ben = await start("Ben", created.circle.inviteCode);
  const cleo = await start("Cleo", created.circle.inviteCode);
  const outsider = await start("Zed");
  await api(port, "POST", "/api/circles", { token: outsider.token, body: { name: "others" }, status: 201 });
  const social = await api(port, "POST", "/api/socials", { token: host.token, body: { note: "Dinner" }, status: 201 });
  for (const guest of [ben, cleo]) await api(port, "POST", `/api/socials/${social.social.id}/reply`, { token: guest.token, body: { reply: "in" }, status: 200 });
  return { host, ben, cleo, outsider, circle: created.circle.id as string, chat: `/api/socials/${social.social.id}/chat`, link: `/api/socials/${social.social.id}/chat/wa-link` };
}

const addGroup = (db: any, id = "g1", name = "Dinner crew") => db.prepare("INSERT INTO wa_groups (wa_group_id, name, updated_at) VALUES (?, ?, 1)").run(id, name);
const sync = async (port: number, p: Person, chat: string) => (await api(port, "GET", chat, { token: p.token })).chat.waSync;

test("no groups reported: waSync has no groups and no link", async () => {
  await withApp(async ({ port }) => {
    const s = await setup(port);
    assert.deepEqual(await sync(port, s.host, s.chat), { link: null, hasWaGroups: false });
    assert.deepEqual((await api(port, "GET", "/api/wa/groups", { token: s.host.token })).groups, []);
  });
});

test("propose turns sync on for everyone and posts a system line", async () => {
  await withApp(async ({ port, db }) => {
    const s = await setup(port);
    addGroup(db);
    assert.equal((await sync(port, s.ben, s.chat)).hasWaGroups, true);
    const res = await api(port, "POST", s.link, { token: s.host.token, body: { waGroupId: "g1" }, status: 201 });
    assert.equal(res.waSync.link.status, "active");
    assert.equal(res.waSync.link.requestedByName, "Alex");
    assert.equal("myConsent" in res.waSync.link, false);
    assert.equal("approvedUsers" in res.waSync.link, false);
    const seen = (await sync(port, s.ben, s.chat)).link;
    assert.equal(seen.waGroupName, "Dinner crew");
    const line = db.prepare("SELECT user_id, body FROM messages WHERE kind = 'system' AND body LIKE '%WhatsApp%'").get();
    assert.equal(line.body, "Alex turned on WhatsApp sync with Dinner crew");
    assert.equal(line.user_id, s.host.user.id);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM wa_outbox").get().n, 0);
  });
});

test("unknown group and duplicate links are rejected", async () => {
  await withApp(async ({ port, db }) => {
    const s = await setup(port);
    addGroup(db);
    await api(port, "POST", s.link, { token: s.host.token, body: { waGroupId: "nope" }, status: 404 });
    await api(port, "POST", s.link, { token: s.host.token, body: {}, status: 404 });
    await api(port, "POST", s.link, { token: s.host.token, body: { waGroupId: "g1" }, status: 201 });
    await api(port, "POST", s.link, { token: s.ben.token, body: { waGroupId: "g1" }, status: 409 });
  });
});

test("the consent route is gone", async () => {
  await withApp(async ({ port, db }) => {
    const s = await setup(port);
    addGroup(db);
    const linkId = (await api(port, "POST", s.link, { token: s.host.token, body: { waGroupId: "g1" }, status: 201 })).waSync.link.id;
    await api(port, "POST", `/api/wa/links/${linkId}/consent`, { token: s.ben.token, body: { status: "approved" }, status: 404 });
  });
});

test("stop ends the link, posts a system line and the chat can be proposed again", async () => {
  await withApp(async ({ port, db }) => {
    const s = await setup(port);
    addGroup(db);
    const linkId = (await api(port, "POST", s.link, { token: s.host.token, body: { waGroupId: "g1" }, status: 201 })).waSync.link.id;
    const stopped = await api(port, "POST", `/api/wa/links/${linkId}/stop`, { token: s.ben.token, body: {}, status: 200 });
    assert.equal(stopped.waSync.link, null);
    const row = db.prepare("SELECT status, stopped_by, stopped_at FROM wa_links WHERE id = ?").get(linkId);
    assert.equal(row.status, "stopped");
    assert.equal(row.stopped_by, s.ben.user.id);
    assert.ok(row.stopped_at > 0);
    const line = db.prepare("SELECT user_id FROM messages WHERE body = 'Ben turned off WhatsApp sync' AND kind = 'system'").get();
    assert.equal(line.user_id, s.ben.user.id);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM wa_outbox").get().n, 0);
    const again = await api(port, "POST", s.link, { token: s.cleo.token, body: { waGroupId: "g1" }, status: 201 });
    assert.notEqual(again.waSync.link.id, linkId);
  });
});

test("people outside the event cannot use the link routes", async () => {
  await withApp(async ({ port, db }) => {
    const s = await setup(port);
    addGroup(db);
    await api(port, "POST", s.link, { token: s.outsider.token, body: { waGroupId: "g1" }, status: 404 });
    const linkId = (await api(port, "POST", s.link, { token: s.host.token, body: { waGroupId: "g1" }, status: 201 })).waSync.link.id;
    await api(port, "POST", `/api/wa/links/${linkId}/stop`, { token: s.outsider.token, body: {}, status: 404 });
    assert.equal(db.prepare("SELECT status FROM wa_links WHERE id = ?").get(linkId).status, "active");
  });
});

test("only event chats carry waSync", async () => {
  await withApp(async ({ port, db }) => {
    const s = await setup(port);
    addGroup(db);
    const circleChat = (await api(port, "GET", "/api/circles/chat", { token: s.host.token })).chat;
    assert.equal(circleChat.waSync, null);
    const chatId = db.prepare("SELECT id FROM chats WHERE circle_id = ? AND kind = 'circle'").get(s.circle).id;
    const linkId = (await api(port, "POST", s.link, { token: s.host.token, body: { waGroupId: "g1" }, status: 201 })).waSync.link.id;
    db.prepare("UPDATE wa_links SET status = 'stopped' WHERE id = ?").run(linkId);
    // A link row aimed at the circle chat cannot be driven through the routes.
    db.prepare("INSERT INTO wa_links (id, chat_id, wa_group_id, wa_group_name, requested_by, status, created_at) VALUES ('x', ?, 'g1', 'Dinner crew', ?, 'active', 1)").run(chatId, s.host.user.id);
    await api(port, "POST", "/api/wa/links/x/stop", { token: s.host.token, body: {}, status: 404 });
  });
});
