import assert from "node:assert/strict";
import test from "node:test";
import { FORMS, formIndexForLevel, parseStoredForm, shouldEvolve, tacoLevel } from "../public/js/home/taco-form.js";
import { formAnchors, formLayers } from "../public/js/home/taco-form-art.js";
import { fillLayer } from "../public/js/home/taco-fill-art.js";
import { isBirthdayUser, outfitsFor } from "../public/js/home/taco-outfit.js";
import { outfitLayer } from "../public/js/home/taco-outfit-art.js";
import { moodFor, moodOfReason, moodReason } from "../public/js/home/mascot-mood.js";
import {
  autoBubbleLine, bubbleLines, canShowToday, localDay, moodLine, petLineAllowed, pickBubbleLine, readShown,
} from "../public/js/home/taco-bubble.js";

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
  assert.deepEqual(bubbleLines({ ...base, plans: [{}], taco }, live), ["1 plan coming up", "2 more points to Salsa"]);
  assert.deepEqual(bubbleLines({ ...base, plans: [{}], taco: { pointsToNext: 2 } }, live), ["1 plan coming up"]);
});

test("pickBubbleLine uses the pick value and returns null without lines", () => {
  const data = { ...base, plans: [{}], taco: { pointsToNext: 1, next: { name: "Cheese" } } };
  assert.equal(pickBubbleLine(data, live, 0), "1 plan coming up");
  assert.equal(pickBubbleLine(data, live, 0.99), "1 more point to Cheese");
  assert.equal(pickBubbleLine({ ...base, loaded: false }, live, 0.5), null);
});

test("the level line counts points", () => {
  const lines = (n: number) => bubbleLines({ ...base, plans: [{}], taco: { pointsToNext: n, next: { name: "Salsa" } } }, live);
  assert.equal(lines(1)[1], "1 more point to Salsa");
  assert.equal(lines(4)[1], "4 more points to Salsa");
});

const NOW = new Date(2026, 11, 10, 14).getTime();
const ME = { user: { id: "me" } };
const today = { creator: { id: "me" }, forDate: "2026-12-10", endsOn: "2026-12-10", joined: [] as any[] };
const reasonOf = (plans: any[], now = NOW, socials: any[] = []) => moodReason({ me: ME, plans, socials, now });

test("mood reasons match the mood that moodFor gives", () => {
  assert.equal(reasonOf([today]), "today");
  const fresh = { ...today, forDate: "2026-12-20", endsOn: "2026-12-20", joined: [{ id: "x", reply: "in", joinedAt: NOW - 60_000 }] };
  assert.equal(reasonOf([fresh]), "joined");
  assert.equal(reasonOf([], new Date(2026, 11, 10, 23, 30).getTime()), "late");
  const maybe = { creator: { id: "z" }, forDate: "2026-12-10", endsOn: "2026-12-10", joined: [{ id: "me", reply: "maybe" }] };
  assert.equal(reasonOf([maybe]), "maybe");
  assert.equal(reasonOf([]), "quiet");
  assert.equal(moodReason({ me: null, plans: [], socials: [], now: NOW }), "none");
  const expected: Record<string, string> = { today: "excited", joined: "excited", late: "sleepy", maybe: "neutral", quiet: "hungry", sad: "sad", none: "neutral" };
  for (const [reason, mood] of Object.entries(expected)) assert.equal(moodOfReason(reason), mood, reason);
  assert.equal(moodFor({ me: ME, plans: [today], socials: [], now: NOW }), "excited");
  assert.equal(moodFor({ me: ME, plans: [], socials: [], now: NOW }), "hungry");
});

test("the bubble prefers the mood line and falls back to data lines", () => {
  const data = { ...base, plans: [{}], reason: "quiet" };
  assert.equal(autoBubbleLine(data, live, 0), "Quiet day, I'm hungry for plans");
  assert.equal(autoBubbleLine(data, live, 0.69), "Quiet day, I'm hungry for plans");
  assert.equal(autoBubbleLine(data, live, 0.9), "1 plan coming up");
  assert.equal(autoBubbleLine({ ...data, reason: "none" }, live, 0.1), "1 plan coming up");
  assert.equal(autoBubbleLine({ ...base, reason: "late" }, live, 0.95), "Nothing planned yet 👀");
  assert.equal(autoBubbleLine({ ...base, loaded: false, reason: "quiet" }, live, 0.1), null);
  assert.equal(autoBubbleLine({ ...base, socials: undefined, plans: undefined, reason: "late" }, live, 0.95), "It's late, I'm sleepy 😴");
  assert.equal(autoBubbleLine({ ...base, loaded: false, reason: "none" }, live, 0.5), null);
  for (const reason of ["today", "joined", "late", "maybe", "quiet", "sad"]) {
    const text = moodLine(reason)!;
    assert.ok(text.length > 0 && !text.includes("\u2014"), reason);
  }
  assert.equal(moodLine("none"), null);
});

test("a pet shows the mood line at most once every 20 seconds", () => {
  assert.equal(petLineAllowed(null, 5), true);
  assert.equal(petLineAllowed(1000, 20_999), false);
  assert.equal(petLineAllowed(1000, 21_000), true);
});

test("each form has its own silhouette, anchors and accessories", () => {
  const shells = new Set<string>();
  const accessory: Record<string, string> = { baby: "t-pleats", kid: "t-sprout", teen: "t-mohawk", hero: "t-cape", legendary: "t-wings" };
  for (const form of FORMS) {
    const svg = formLayers(form, 6, true);
    shells.add(svg.slice(svg.indexOf('class="t-back"'), svg.indexOf('class="t-front"')));
    assert.ok(svg.includes(accessory[form]), `${form} ${accessory[form]}`);
    assert.equal((svg.match(/class="t-back"/g) ?? []).length, 1);
    assert.equal((svg.match(/class="t-front"/g) ?? []).length, 1);
    const { face, hat } = formAnchors(form);
    assert.ok(face.s > 0 && hat.s > 0, form);
  }
  assert.equal(shells.size, FORMS.length, "five different shells");
  assert.ok(formLayers("legendary", 6, true).includes("t-aura"));
  assert.ok(!formLayers("legendary", 6).includes("t-aura"), "the glow is for the home taco only");
  assert.ok(formLayers("legendary", 6).includes("t-outer-shell"));
});

test("fillings add one ingredient per level and baby has none", () => {
  const names = ["meat", "lettuce", "cheese", "tomato", "salsa", "guac"];
  for (let level = 1; level <= 6; level++) {
    const svg = formLayers(FORMS[formIndexForLevel(level)], level);
    const found = [...svg.matchAll(/t-fill-(\w+)/g)].map((m) => m[1]);
    assert.deepEqual(found, names.slice(0, level), `level ${level}`);
  }
  assert.ok(!formLayers("baby", 0).includes("t-fill"));
  assert.ok(!formLayers("baby", 3).includes("t-fill"), "baby has no band");
  assert.equal(fillLayer(0, { x: 0, y: 0, w: 10, h: 10, r: 1 }), "");
  assert.notEqual(formLayers("kid", 1), formLayers("kid", 2));
  assert.notEqual(formLayers("teen", 3), formLayers("teen", 4));
});

test("hats and sunglasses use each form's own anchors", () => {
  const spots = new Set<string>();
  for (const form of FORMS) {
    const layer = outfitLayer(["santa", "shades"], formAnchors(form));
    const { face, hat } = formAnchors(form);
    assert.ok(layer.includes(`translate(${hat.x} ${hat.y}) rotate(${hat.r}) scale(${hat.s})`), form);
    assert.ok(layer.includes(`translate(${face.x} ${face.y}) rotate(-28) scale(${face.s})`), form);
    spots.add(`${hat.x},${hat.y}`);
  }
  assert.equal(spots.size, FORMS.length);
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
