import assert from "node:assert/strict";
import test from "node:test";
import { levelOf, ringTier } from "../public/js/taco/ring-logic.js";

test("ringTier maps the seven levels onto five tiers", () => {
  const tiers = [0, 1, 2, 3, 4, 5, 6].map((level) => ringTier(level));
  assert.deepEqual(tiers, ["plain", "color", "color", "metal", "metal", "glow", "legend"]);
  assert.equal(ringTier(99), "legend");
  assert.equal(ringTier(-1), "plain");
  assert.equal(ringTier(undefined), "plain");
  assert.equal(ringTier(NaN), "plain");
});

test("levelOf reads the person, then the viewer, then circle members, then chat participants, else 0", () => {
  const ctx = {
    me: { user: { id: "me" }, taco: { level: 4 } },
    members: [{ id: "m1", taco: { level: 2 } }, { id: "m2" }],
    participants: [{ id: "p1", level: 5 }, { id: "m2", level: 1 }],
  };
  assert.equal(levelOf({ id: "x", taco: { level: 6 } }, ctx), 6);
  assert.equal(levelOf({ id: "me" }, ctx), 4);
  assert.equal(levelOf({ id: "m1" }, ctx), 2);
  assert.equal(levelOf({ id: "p1" }, ctx), 5);
  assert.equal(levelOf({ id: "m2" }, ctx), 1, "a member without a level falls through to the chat");
  assert.equal(levelOf({ id: "nobody" }, ctx), 0);
  assert.equal(levelOf({ id: "me", taco: { level: 0 } }, ctx), 0, "an explicit 0 wins");
  assert.equal(levelOf(null, ctx), 0);
  assert.equal(levelOf({ id: "m1" }), 0);
});
