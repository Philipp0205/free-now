import assert from "node:assert/strict";
import test from "node:test";
import { celebrateKeys, lostKeys } from "../public/js/home/mascot-events.js";

const NOW = new Date(2026, 5, 10, 14, 0).getTime();
const day = "2026-06-10";
const person = (id: string) => ({ id });
const reply = (id: string, value = "coming") => ({ id, reply: value, joinedAt: NOW });
const priv = (joined: unknown[], extra: Record<string, unknown> = {}) =>
  ({ id: "p1", forDate: day, time: "19:00", endsAt: null, creator: person("me"), invitees: [person("me"), person("a"), person("b")], joined, ...extra });
const snap = (plans: unknown[] = [], extra: Record<string, unknown> = {}) =>
  ({ circleId: "c1", plans, socials: [], recentPlans: [], recentSocials: [], ...extra });

test("celebrate: the last invitee saying in fires once", () => {
  const before = snap([priv([reply("a")])]);
  const after = snap([priv([reply("a"), reply("b")])]);
  assert.deepEqual(celebrateKeys(before, after, "me"), ["plan:p1"]);
  assert.deepEqual(celebrateKeys(after, after, "me"), [], "already complete");
});

test("celebrate: maybe and declined do not count", () => {
  const before = snap([priv([reply("a")])]);
  assert.deepEqual(celebrateKeys(before, snap([priv([reply("a"), reply("b", "maybe")])]), "me"), []);
  assert.deepEqual(celebrateKeys(before, snap([priv([reply("a"), reply("b", "declined")])]), "me"), []);
});

test("celebrate: never on the first snapshot or after a circle switch", () => {
  const after = snap([priv([reply("a"), reply("b")])]);
  assert.deepEqual(celebrateKeys(null, after, "me"), []);
  assert.deepEqual(celebrateKeys(snap([priv([reply("a")])], { circleId: "c2" }), after, "me"), []);
});

test("celebrate: public events and events you are not in are ignored", () => {
  const open = (extra = {}) => priv([reply("a"), reply("b")], { invitees: undefined, ...extra });
  assert.deepEqual(celebrateKeys(snap([open({ joined: [reply("a")] })]), snap([open()]), "me"), []);
  const stranger = { creator: person("x"), invitees: [person("a")] };
  const before = snap([priv([], stranger)]);
  assert.deepEqual(celebrateKeys(before, snap([priv([reply("a")], stranger)]), "me"), []);
});

test("celebrate: an invitee of the event counts as in it", () => {
  const theirs = { creator: person("x"), invitees: [person("x"), person("me"), person("a")] };
  const before = snap([priv([reply("me")], theirs)]);
  assert.deepEqual(celebrateKeys(before, snap([priv([reply("me"), reply("a")], theirs)]), "me"), ["plan:p1"]);
});

const gone = snap([]);
const had = snap([priv([])]);

test("sad: an event you host that vanished before it ended", () => {
  assert.deepEqual(lostKeys(had, gone, "me", NOW), ["plan:p1"]);
});

test("sad: not on the first snapshot or after a circle switch", () => {
  assert.deepEqual(lostKeys(null, gone, "me", NOW), []);
  assert.deepEqual(lostKeys(had, snap([], { circleId: "c2" }), "me", NOW), []);
});

test("sad: not when it ended, or moved to the recent list", () => {
  assert.deepEqual(lostKeys(snap([priv([], { endsAt: NOW - 1000 })]), gone, "me", NOW), []);
  assert.deepEqual(lostKeys(had, snap([], { recentPlans: [priv([])] }), "me", NOW), []);
});

test("sad: not for events you were never in, nor ones still there", () => {
  assert.deepEqual(lostKeys(snap([priv([], { creator: person("x") })]), gone, "me", NOW), []);
  assert.deepEqual(lostKeys(had, had, "me", NOW), []);
});

test("sad: a joined social that vanished counts, your own ended free post does not", () => {
  const social = (creator: string) => ({ id: "s1", startsAt: null, expiresAt: NOW + 3600_000, creator: person(creator), joined: [reply("me", "join")] });
  const withSocial = (creator: string) => snap([], { socials: [social(creator)] });
  assert.deepEqual(lostKeys(withSocial("x"), gone, "me", NOW), ["social:s1"]);
  assert.deepEqual(lostKeys(withSocial("me"), gone, "me", NOW), []);
});
