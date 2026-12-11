import assert from "node:assert/strict";
import test from "node:test";
import { moodFor } from "../public/js/home/mascot-mood.js";

const ME = { user: { id: "me" } };
const at = (h: number, m = 0) => new Date(2026, 5, 10, h, m).getTime();
const day = "2026-06-10";
const plan = (extra: Record<string, unknown> = {}) => ({ id: "p1", forDate: day, time: "19:00", endsAt: null, creator: { id: "other" }, joined: [], ...extra });
const mood = (now: number, plans: unknown[] = [], socials: unknown[] = []) => moodFor({ me: ME, plans, socials, now });
const joinOf = (reply: string, joinedAt = 0) => ({ id: "me", reply, joinedAt });

test("a quiet afternoon with nothing planned is hungry", () => {
  assert.equal(mood(at(14)), "hungry");
});

test("hosting or being in an event today is excited, and a declined one is not", () => {
  assert.equal(mood(at(14), [plan({ creator: { id: "me" } })]), "excited");
  assert.equal(mood(at(14), [plan({ joined: [joinOf("coming")] })]), "excited");
  assert.equal(mood(at(14), [plan({ joined: [joinOf("declined")] })]), "hungry");
  assert.equal(mood(at(14), [plan({ joined: [joinOf("maybe")] })]), "neutral");
});

test("events tomorrow or already ended do not excite", () => {
  assert.equal(mood(at(14), [plan({ forDate: "2026-06-11", creator: { id: "me" } })]), "hungry");
  assert.equal(mood(at(14), [plan({ creator: { id: "me" }, endsAt: at(13) })]), "hungry");
  assert.equal(mood(at(14), [plan({ creator: { id: "me" }, endedAt: at(12) })]), "hungry");
});

test("a social you are in that is live today is excited", () => {
  const social = { id: "s1", startsAt: at(13), expiresAt: at(16), creator: { id: "other" }, joined: [joinOf("join")] };
  assert.equal(mood(at(14), [], [social]), "excited");
});

test("a friend joining your event in the last 10 minutes is excited, even tomorrow", () => {
  const joined = (when: number) => [{ id: "friend", reply: "coming", joinedAt: when }];
  const mine = (when: number) => plan({ forDate: "2026-06-12", creator: { id: "me" }, joined: joined(when) });
  assert.equal(mood(at(14), [plan({ forDate: "2026-06-12", creator: { id: "other" }, joined: joined(at(13, 55)) })]), "hungry");
  assert.equal(moodFor({ me: ME, plans: [mine(at(13, 55))], socials: [], now: at(14) }), "excited");
  assert.equal(moodFor({ me: ME, plans: [mine(at(13, 49))], socials: [], now: at(14) }), "hungry");
});

test("sleepy from 23:00 to 05:59, with the edges", () => {
  assert.equal(mood(at(22, 59)), "hungry");
  assert.equal(mood(at(23, 0)), "sleepy");
  assert.equal(mood(at(0, 0)), "sleepy");
  assert.equal(mood(at(5, 59)), "sleepy");
  assert.equal(mood(at(6, 0)), "hungry");
});

test("priority: excited beats sleepy, and live is never sleepy", () => {
  assert.equal(mood(at(23, 30), [plan({ creator: { id: "me" } })]), "excited");
  const live = { id: "s1", startsAt: null, expiresAt: at(23, 30) + 3600_000, creator: { id: "me" }, joined: [] };
  assert.notEqual(mood(at(23, 30), [], [live]), "sleepy");
});

test("no signed in person is neutral", () => {
  assert.equal(moodFor({ me: null, plans: [], socials: [], now: at(14) }), "neutral");
});
