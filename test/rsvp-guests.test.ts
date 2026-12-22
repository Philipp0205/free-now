import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { compactWho } from "../public/js/compact-home.js";
import { cardCrowd, goingCrowd, guestCount } from "../public/js/map-pin.js";
import { attendanceText, guestName, guestReplyLine, GUEST_COPY } from "../public/js/plans/guest-copy.js";
import { groupJoinedByCircle } from "../src/social/circle-counts.js";
import { openDb } from "../src/db.js";
import { api, testEmail, withApp } from "./http.js";

for (const kind of ["plans", "socials"] as const) {
  test(`${kind} hosts can bring guests without joining their own event`, async () => {
    await withApp(async ({ port }) => {
      const host = await api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name: "Host" }, status: 201 });
      await api(port, "POST", "/api/circles", { token: host.token, body: { name: "Friends" }, status: 201 });
      const key = kind === "plans" ? "plan" : "social";
      const created = await api(port, "POST", `/api/${kind}`, { token: host.token, body: { note: "Dinner" }, status: 201 });
      const url = `/api/${kind}/${created[key].id}/reply`;
      for (const guests of [-1, 10, 1.5, "2", null]) {
        await api(port, "POST", url, { token: host.token, body: { reply: "in", guests }, status: 400 });
      }
      await api(port, "POST", url, { token: host.token, body: { reply: "maybe", guests: 2 }, status: 400 });
      const result = await api(port, "POST", url, { token: host.token, body: { reply: "in", guests: 2 } });
      const item = result[key];
      assert.equal(item.creator.guests, 2);
      assert.equal(item.joined.length, 0);
      assert.equal(goingCrowd(item.creator, item.joined).total, 3);
      assert.equal(attendanceText(cardCrowd(item.creator, item.joined)), "3 coming");
      assert.equal(compactWho(item.creator, item.joined).text, "Host");
      assert.equal(guestName(item.creator), "Host · +2");
      assert.equal(GUEST_COPY.brings(item.creator.name, item.creator.guests), "Host brings 2 guests");
      const listed = await api(port, "GET", `/api/${kind}`, { token: host.token });
      assert.equal(listed[kind][0].creator.guests, 2);
      const groups = groupJoinedByCircle({
        linked: [{ id: "a", name: "A" }, { id: "b", name: "B" }],
        viewerCircleIds: ["a", "b"], hostId: item.creator.id, hostGuests: item.creator.guests,
        joins: item.joined, memberOf: new Map([[item.creator.id, ["a"]]]),
      });
      assert.equal(groups[0].count, 3);
      const cleared = await api(port, "POST", url, { token: host.token, body: { reply: "in", guests: 0 } });
      assert.equal(cleared[key].creator.guests, 0);
    });
  });

  test(`${kind} replies validate, store, retain and clear guest counts`, async () => {
    await withApp(async ({ port }) => {
      const host = await api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name: "Host" }, status: 201 });
      const circle = await api(port, "POST", "/api/circles", { token: host.token, body: { name: "Friends" }, status: 201 });
      const member = await api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name: "Alex", code: circle.circle.inviteCode }, status: 201 });
      const key = kind === "plans" ? "plan" : "social";
      const created = await api(port, "POST", `/api/${kind}`, { token: host.token, body: { note: "Dinner" }, status: 201 });
      const url = `/api/${kind}/${created[key].id}`;
      const reply = (body: object, status = 200) => api(port, "POST", `${url}/reply`, { token: member.token, body, status });
      for (const guests of [-1, 10, 1.5, "2", null, true]) {
        const bad = await reply({ reply: "in", guests }, 400);
        assert.match(bad.error, /guests/);
      }
      let result = await reply({ reply: "in" });
      assert.equal(result[key].joined[0].guests, 0);
      assert.equal(attendanceText(cardCrowd(result[key].creator, result[key].joined)), "2 coming");
      result = await reply({ reply: "in", guests: 2 });
      const item = result[key];
      assert.equal(item.joined[0].guests, 2);
      const listed = await api(port, "GET", `/api/${kind}`, { token: host.token });
      assert.equal(listed[kind][0].joined[0].guests, 2);
      const crowd = cardCrowd(item.creator, item.joined);
      assert.equal(attendanceText(crowd), "4 coming");
      assert.equal(crowd.people.length + guestCount(crowd.people), 4);
      assert.equal(goingCrowd(item.creator, item.joined).total, 4);
      assert.equal(compactWho(item.creator, item.joined).more, 0);
      assert.equal(compactWho(item.creator, item.joined).text, "Host, Alex");
      assert.equal(guestName(item.creator), "Host");
      assert.equal(guestName(item.joined[0]), "Alex · +2");
      assert.equal(guestReplyLine(item.joined[0], "Alex is in, arriving 18:00", false), "Alex · +2 is in, arriving 18:00");
      assert.equal(guestReplyLine(item.joined[0], "You're in", true), "Alex · +2 is in");
      assert.equal(guestReplyLine(item.creator, "Host is in", false), "Host is in");
      assert.equal(GUEST_COPY.brings(item.joined[0].name, 1), "Alex brings 1 guest");
      result = await reply({ reply: "in" });
      assert.equal(result[key].joined[0].guests, 2);
      if (kind === "socials") {
        await reply({ reply: "in", eta: 10 });
        result = await reply({ reply: "in", guests: 3 });
        assert.equal(result[key].joined[0].etaMin, 10);
        assert.equal(result[key].joined[0].guests, 3);
      }
      for (const next of ["maybe", "declined"]) {
        result = await reply({ reply: next, guests: 9 });
        assert.equal(result[key].joined[0].guests, 0);
        assert.equal(goingCrowd(result[key].creator, result[key].joined).total, 1);
        assert.equal(attendanceText(cardCrowd(result[key].creator, result[key].joined)), "1 coming");
        result = await reply({ reply: "in" });
        assert.equal(result[key].joined[0].guests, 0);
        await reply({ reply: "in", guests: 9 });
      }

      await api(port, "POST", `${url}/leave`, { token: member.token, body: {}, status: 200 });
      result = await reply({ reply: "in" });
      assert.equal(result[key].joined[0].guests, 0);
      const groups = groupJoinedByCircle({
        linked: [{ id: "a", name: "A" }, { id: "b", name: "B" }],
        viewerCircleIds: ["a", "b"], hostId: item.creator.id, joins: item.joined,
        memberOf: new Map([[item.creator.id, ["a"]], [item.joined[0].id, ["b"]]]),
      });
      assert.deepEqual(groups.map((group) => group.count), [1, 3]);
    });
  });
}

test("existing replies gain a zero guest count during migration", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hangry-guests-"));
  const file = path.join(dir, "db.sqlite");
  try {
    const old = openDb(file);
    old.exec(`
      INSERT INTO users (id, name, token_hash, buzz_token, created_at) VALUES ('u', 'Host', 'h', 'b', 0);
      INSERT INTO circles (id, name, invite_code, created_by, created_at) VALUES ('c', 'Friends', 'CODE1234', 'u', 0);
      INSERT INTO plans (id, circle_id, creator_id, note, for_date, created_at) VALUES ('p', 'c', 'u', 'Dinner', '2026-12-20', 0);
      INSERT INTO socials (id, circle_id, creator_id, note, created_at, expires_at, last_notified_at) VALUES ('s', 'c', 'u', 'Coffee', 0, 1000, 0);
      INSERT INTO plan_joins (plan_id, user_id, joined_at) VALUES ('p', 'u', 0);
      INSERT INTO social_joins (social_id, user_id, joined_at) VALUES ('s', 'u', 0);
      ALTER TABLE plan_joins DROP COLUMN guests;
      ALTER TABLE social_joins DROP COLUMN guests;
      ALTER TABLE plans DROP COLUMN host_guests;
      ALTER TABLE socials DROP COLUMN host_guests;
    `);
    old.close();
    const db = openDb(file);
    try {
      assert.equal(db.prepare("SELECT guests FROM plan_joins").get()?.guests, 0);
      assert.equal(db.prepare("SELECT guests FROM social_joins").get()?.guests, 0);
      assert.equal(db.prepare("SELECT host_guests FROM plans").get()?.host_guests, 0);
      assert.equal(db.prepare("SELECT host_guests FROM socials").get()?.host_guests, 0);
    } finally {
      db.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
