import assert from "node:assert/strict";
import test from "node:test";
import { FORMS, formIndexForLevel, parseStoredForm, shouldEvolve, tacoLevel } from "../public/js/home/taco-form.js";
import { isBirthdayUser, outfitsFor } from "../public/js/home/taco-outfit.js";
import { bubbleLines, canShowToday, localDay, pickBubbleLine, readShown } from "../public/js/home/taco-bubble.js";

const live = (s: any) => s.live === true;
const base = { loaded: true, meId: "me", socials: [] as any[], plans: [] as any[], taco: undefined as any };

test("levels map to five forms and bad levels are baby", () => {
  const forms = [0, 1, 2, 3, 4, 5, 6].map((l) => FORMS[formIndexForLevel(l)]);
  assert.deepEqual(forms, ["baby", "kid", "kid", "teen", "teen", "hero", "legendary"]);
  assert.equal(tacoLevel({ level: 99 }), 6);
  for (const bad of [undefined, null, { level: "x" }, { level: -2 }]) assert.equal(tacoLevel(bad), 0);
});

test("the evolve moment needs a stored lower form; first load and bad values are silent", () => {
  assert.equal(shouldEvolve(parseStoredForm(null), 2), false);
  assert.equal(shouldEvolve(parseStoredForm("junk"), 2), false);
  assert.equal(parseStoredForm("9"), -1);
  assert.equal(parseStoredForm("3"), 3);
  assert.equal(shouldEvolve(1, 2), true);
  assert.equal(shouldEvolve(2, 2), false);
  assert.equal(shouldEvolve(3, 2), false);
});

test("outfits follow the local date and the birthday flag", () => {
  assert.deepEqual(outfitsFor(new Date(2026, 11, 10)), ["santa"]);
  assert.deepEqual(outfitsFor(new Date(2026, 11, 10), true), ["party"]);
  assert.deepEqual(outfitsFor(new Date(2026, 5, 1)), ["shades"]);
  assert.deepEqual(outfitsFor(new Date(2026, 7, 31), true), ["party", "shades"]);
  assert.deepEqual(outfitsFor(new Date(2026, 2, 3)), []);
  assert.equal(isBirthdayUser({ buzzAnimation: "birthday" }), true);
  assert.equal(isBirthdayUser({}), false);
  assert.equal(isBirthdayUser(undefined), false);
});

test("bubble lines come only from data the client has", () => {
  assert.deepEqual(bubbleLines({ ...base, loaded: false }, live), []);
  assert.deepEqual(bubbleLines({ ...base, socials: undefined, plans: undefined }, live), []);
  assert.deepEqual(bubbleLines(base, live), ["Nothing planned yet 👀"]);
  const socials = [{ live: true, creator: { id: "a" } }, { live: true, creator: { id: "b" } }, { live: true, creator: { id: "me" } }];
  assert.deepEqual(bubbleLines({ ...base, socials: socials.slice(0, 1), plans: [{}, {}] }, live), ["1 friend is free now", "2 plans coming up"]);
  assert.equal(bubbleLines({ ...base, socials }, live)[0], "2 friends are free now");
  const taco = { pointsToNext: 2, next: { name: "Salsa" } };
  assert.deepEqual(bubbleLines({ ...base, plans: [{}], taco }, live), ["1 plan coming up", "2 more events to Salsa"]);
  assert.deepEqual(bubbleLines({ ...base, plans: [{}], taco: { pointsToNext: 2 } }, live), ["1 plan coming up"]);
});

test("pickBubbleLine uses the pick value and returns null without lines", () => {
  const data = { ...base, plans: [{}], taco: { pointsToNext: 1, next: { name: "Cheese" } } };
  assert.equal(pickBubbleLine(data, live, 0), "1 plan coming up");
  assert.equal(pickBubbleLine(data, live, 0.99), "1 more event to Cheese");
  assert.equal(pickBubbleLine({ ...base, loaded: false }, live, 0.5), null);
});

test("the bubble is capped at three a day and tolerates bad saved data", () => {
  const now = new Date(2026, 11, 10, 9);
  const day = localDay(now);
  assert.equal(day, "2026-12-10");
  assert.equal(canShowToday(readShown(JSON.stringify({ day, count: 2 }), now)), true);
  assert.equal(canShowToday(readShown(JSON.stringify({ day, count: 3 }), now)), false);
  assert.equal(canShowToday(readShown(JSON.stringify({ day: "2026-12-09", count: 3 }), now)), true);
  for (const bad of ["{", null, "7", '{"day":1,"count":"x"}']) assert.equal(readShown(bad, now).count, 0);
});
