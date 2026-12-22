import assert from "node:assert/strict";
import test from "node:test";
import { api, testEmail, withApp } from "./http.js";

async function setup(port: number) {
  const host = await api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name: "Alex" }, status: 201 });
  const created = await api(port, "POST", "/api/circles", { body: { name: "Host crew" }, token: host.token, status: 201 });
  const member = await api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name: "Veit", code: created.circle.inviteCode }, status: 201 });
  const second = await api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name: "Sam", code: created.circle.inviteCode }, status: 201 });
  return { host, member, second };
}

test("host transfer works for socials and keeps the old host in", async () => {
  await withApp(async ({ port, db }) => {
    const { host, member } = await setup(port);
    const created = await api(port, "POST", "/api/socials", { token: host.token, body: { note: "Coffee" }, status: 201 });
    await api(port, "POST", `/api/socials/${created.social.id}/join`, { token: member.token, body: {}, status: 200 });
    await api(port, "POST", `/api/socials/${created.social.id}/host`, {
      token: host.token,
      body: { userId: member.user.id },
      status: 200,
    });
    const row = db.prepare("SELECT creator_id FROM socials WHERE id = ?").get(created.social.id) as { creator_id: string };
    assert.equal(row.creator_id, member.user.id);
    const oldJoin = db.prepare("SELECT reply FROM social_joins WHERE social_id = ? AND user_id = ?").get(created.social.id, host.user.id) as { reply: string } | undefined;
    assert.equal(oldJoin?.reply, "coming");
    await api(port, "POST", `/api/socials/${created.social.id}/host`, {
      token: host.token,
      body: { userId: member.user.id },
      status: 403,
    });
  });
});

test("failed social host transfer rolls back the creator and chat host", async () => {
  await withApp(async ({ port, db }) => {
    const { host, member } = await setup(port);
    const created = await api(port, "POST", "/api/socials", { token: host.token, body: { note: "Coffee" }, status: 201 });
    await api(port, "POST", `/api/socials/${created.social.id}/join`, { token: member.token, body: {}, status: 200 });
    db.prepare(
      "INSERT INTO chats (id, circle_id, kind, ref_id, host_id, title, created_at) VALUES (?, ?, 'social', ?, ?, ?, ?)",
    ).run("host-transfer-chat", created.social.circleId, created.social.id, host.user.id, "Coffee", 1);
    db.exec(`
      CREATE TRIGGER fail_host_transfer_event_line
      BEFORE INSERT ON messages
      WHEN NEW.kind = 'system'
      BEGIN
        SELECT RAISE(ABORT, 'forced host transfer failure');
      END;
    `);

    const response = await api({ port }, "POST", `/api/socials/${created.social.id}/host`, {
      token: host.token,
      body: { userId: member.user.id },
    });
    assert.equal(response.status, 500);

    const row = db.prepare(`
      SELECT s.creator_id, c.host_id FROM socials s
      JOIN chats c ON c.kind = 'social' AND c.ref_id = s.id
      WHERE s.id = ?
    `).get(created.social.id) as { creator_id: string; host_id: string };
    assert.equal(row.creator_id, host.user.id);
    assert.equal(row.host_id, host.user.id);
  });
});

test("host requests accept, decline, and cancel once per person", async () => {
  await withApp(async ({ port, db }) => {
    const { host, member, second } = await setup(port);
    const created = await api(port, "POST", "/api/socials", { token: host.token, body: { note: "Lunch" }, status: 201 });
    await api(port, "POST", `/api/socials/${created.social.id}/join`, { token: member.token, body: {}, status: 200 });
    await api(port, "POST", `/api/socials/${created.social.id}/join`, { token: second.token, body: {}, status: 200 });

    await api(port, "POST", `/api/socials/${created.social.id}/host-request`, { token: member.token, body: {}, status: 200 });
    await api(port, "POST", `/api/socials/${created.social.id}/host-request`, { token: member.token, body: {}, status: 200 });
    const pending = db.prepare("SELECT COUNT(*) AS n FROM host_transfer_requests WHERE kind = 'social' AND event_id = ?").get(created.social.id) as { n: number };
    assert.equal(Number(pending.n), 1);

    await api(port, "POST", `/api/socials/${created.social.id}/host-request/${member.user.id}/decline`, { token: host.token, body: {}, status: 200 });
    assert.equal((db.prepare("SELECT COUNT(*) AS n FROM host_transfer_requests WHERE kind = 'social' AND event_id = ?").get(created.social.id) as { n: number }).n, 0);

    await api(port, "POST", `/api/socials/${created.social.id}/host-request`, { token: member.token, body: {}, status: 200 });
    await api(port, "DELETE", `/api/socials/${created.social.id}/host-request`, { token: member.token, body: {}, status: 200 });
    assert.equal((db.prepare("SELECT COUNT(*) AS n FROM host_transfer_requests WHERE kind = 'social' AND event_id = ?").get(created.social.id) as { n: number }).n, 0);

    await api(port, "POST", `/api/socials/${created.social.id}/host-request`, { token: member.token, body: {}, status: 200 });
    await api(port, "POST", `/api/socials/${created.social.id}/host-request/${member.user.id}/accept`, { token: host.token, body: {}, status: 200 });
    const row = db.prepare("SELECT creator_id FROM socials WHERE id = ?").get(created.social.id) as { creator_id: string };
    assert.equal(row.creator_id, member.user.id);
  });
});

test("plans enforce joining membership and transfer the host", async () => {
  await withApp(async ({ port, db }) => {
    const { host, member, second } = await setup(port);
    const created = await api(port, "POST", "/api/plans", {
      token: host.token,
      body: { note: "Pizza", date: "2027-01-10", time: "19:30" },
      status: 201,
    });
    await api(port, "POST", `/api/plans/${created.plan.id}/join`, { token: member.token, body: {}, status: 200 });

    await api(port, "POST", `/api/plans/${created.plan.id}/host-request`, { token: second.token, body: {}, status: 400 });
    await api(port, "POST", `/api/plans/${created.plan.id}/host`, {
      token: member.token,
      body: { userId: member.user.id },
      status: 403,
    });
    await api(port, "POST", `/api/plans/${created.plan.id}/host-request`, { token: member.token, body: {}, status: 200 });
    await api(port, "POST", `/api/plans/${created.plan.id}/host-request/${member.user.id}/accept`, { token: host.token, body: {}, status: 200 });
    const row = db.prepare("SELECT creator_id FROM plans WHERE id = ?").get(created.plan.id) as { creator_id: string };
    assert.equal(row.creator_id, member.user.id);
    const oldJoin = db.prepare("SELECT reply FROM plan_joins WHERE plan_id = ? AND user_id = ?").get(created.plan.id, host.user.id) as { reply: string } | undefined;
    assert.equal(oldJoin?.reply, "coming");
  });
});
