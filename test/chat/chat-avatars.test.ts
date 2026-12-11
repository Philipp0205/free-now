import assert from "node:assert/strict";
import test from "node:test";
import { flushChatNotices } from "../../src/chat/chat.js";
import { api, withApp, testEmail } from "../http.js";

// Fake people only. The db is in memory.

test("chat messages carry the sender id and avatarRev, and participants carry avatarRev but no level", async () => {
  await withApp(async ({ port, db }) => {
    try {
      const alex = await api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name: "Alex" }, status: 201 });
      const created = await api(port, "POST", "/api/circles", { token: alex.token, body: { name: "friends" }, status: 201 });
      const bea = await api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name: "Bea", code: created.circle.inviteCode }, status: 201 });
      const insert = db.prepare("INSERT INTO taco_points (user_id, kind, event_id, role, earned_at) VALUES (?, 'plan', ?, 'join', ?)");
      for (let i = 0; i < 9; i += 1) insert.run(bea.user.id, `seed-${i}`, Date.now());
      db.prepare("UPDATE users SET avatar_rev = 7 WHERE id = ?").run(bea.user.id);

      await api(port, "POST", "/api/circles/chat", { token: bea.token, body: { text: "hello" }, status: 201 });
      const chat = (await api(port, "GET", "/api/circles/chat", { token: alex.token })).chat;
      const message = chat.messages.find((line: { text: string }) => line.text === "hello");
      assert.equal(message.userId, bea.user.id);
      assert.equal(message.avatarRev, 7);
      const byName = (name: string) => chat.participants.find((person: { name: string }) => person.name === name);
      assert.equal("level" in byName("Bea"), false, "no personal level in the chat");
      assert.equal(byName("Bea").avatarRev, 7);
      assert.equal("level" in byName("Alex"), false);
      assert.equal(byName("Alex").avatarRev, null);
    } finally {
      await flushChatNotices(true);
    }
  }, { sent: "envelope" });
});
