import assert from "node:assert/strict";
import test from "node:test";
import { GEAR } from "../public/js/home/taco-gear-art.js";
import { gearFor, gearMarkup, tacoLevel } from "../public/js/home/taco-gear.js";
import { isBirthdayUser, outfitsFor } from "../public/js/home/taco-outfit.js";
import { outfitLayer } from "../public/js/home/taco-outfit-art.js";
import { BUBBLE_COPY } from "../public/js/home/taco-bubble-copy.js";
import { heatReason, moodFor, moodOfReason, moodReason } from "../public/js/home/mascot-mood.js";
import {
  ROTATE_MS, bubbleLines, moodLine, nextLine, petLineAllowed, rotationLines, taughtLineFor,
} from "../public/js/home/taco-bubble.js";

const live = (s: any) => s.live === true;
const base = { loaded: true, meId: "me", socials: [] as any[], plans: [] as any[] };
const NOW = new Date(2026, 11, 10, 14).getTime();

test("each level wears its own gear plus every lower piece, and bad levels wear none", () => {
  const ids = (level: number) => gearFor(level).map((piece) => piece.id);
  assert.deepEqual(ids(0), []);
  assert.deepEqual(ids(1), ["lime"]);
  assert.deepEqual(ids(2), ["bandana", "lime"]);
  assert.deepEqual(ids(3), ["bandana", "lime", "maracas"]);
  assert.deepEqual(ids(4), ["bandana", "lime", "maracas", "sauce"]);
  assert.deepEqual(ids(5), ["poncho", "bandana", "lime", "maracas", "sauce"]);
  assert.deepEqual(ids(6), ["poncho", "bandana", "lime", "maracas", "sauce", "chain", "glints", "podium"]);
  assert.deepEqual(ids(99), ids(6));
  assert.equal(tacoLevel({ level: 99 }), 6);
  for (const bad of [undefined, null, { level: "x" }, { level: -2 }]) assert.equal(tacoLevel(bad), 0);
  for (const piece of GEAR) assert.ok(piece.svg.length > 0 && !piece.svg.includes("\u2014"), piece.id);
});

test("gear markup puts one t-gear group per piece on its layer", () => {
  assert.equal(gearMarkup(0, "on"), "");
  assert.equal(gearMarkup(6, "beside").match(/class="t-gear t-gear-/g)?.length, 2);
  assert.ok(gearMarkup(6, "beside").includes("t-gear-podium") && gearMarkup(6, "beside").includes("t-gear-sauce"));
  assert.ok(!gearMarkup(3, "beside").includes("t-gear-sauce"), "the sauce bottle waits for level 4");
  assert.ok(gearMarkup(3, "on").includes("t-maracas"));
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

test("outfits sit at one fixed anchor", () => {
  const layer = outfitLayer(["santa", "shades"]);
  assert.ok(layer.includes("translate(96 34) rotate(18)"));
  assert.ok(layer.includes("translate(83 66) rotate(-28)"));
});

test("bubble lines come only from data the client has", () => {
  assert.deepEqual(bubbleLines({ ...base, loaded: false }, live), []);
  assert.deepEqual(bubbleLines({ ...base, socials: undefined, plans: undefined }, live), []);
  assert.deepEqual(bubbleLines(base, live), ["Nothing planned yet 👀"]);
  const socials = [{ live: true, creator: { id: "a" } }, { live: true, creator: { id: "b" } }, { live: true, creator: { id: "me" } }];
  assert.deepEqual(bubbleLines({ ...base, socials: socials.slice(0, 1), plans: [{}, {}] }, live), ["1 friend is free now", "2 plans coming up"]);
  assert.equal(bubbleLines({ ...base, socials }, live)[0], "2 friends are free now");
  const personal = { pointsToNext: 2, next: { name: "Fuego" } };
  assert.deepEqual(bubbleLines({ ...base, plans: [{}], taco: personal } as any, live), ["1 plan coming up"], "a personal level makes no line");
});

test("circle lines taught to Sponti join the pool as line plus first name, and map back to the taught line", () => {
  const spontiLines = [{ id: "l1", text: "taco tuesday forever", author: "Alex", mine: true }, { id: "l2", text: "salsa dancing", author: "Bo", mine: false }];
  const lines = bubbleLines({ ...base, plans: [{}], spontiLines }, live);
  assert.deepEqual(lines, ["1 plan coming up", "taco tuesday forever \u2013 Alex", "salsa dancing \u2013 Bo"]);
  assert.equal(taughtLineFor(spontiLines, "salsa dancing \u2013 Bo")?.id, "l2");
  assert.equal(taughtLineFor(spontiLines, "1 plan coming up"), null);
  assert.equal(taughtLineFor(undefined, "x"), null);
  assert.deepEqual(bubbleLines({ ...base, plans: [{}] }, live), ["1 plan coming up"]);
});

test("the rotation puts the heat explainers right after the mood line while the circle is cold or just changed level", () => {
  const heat = { level: 1, plansThisWeek: 0, lastMeetupAt: NOW, next: { name: "Medium", at: 15 }, toNext: 4, praise: null };
  const data = { ...base, plans: [{}], heat, now: NOW + 1000, reason: "quiet" };
  const warm = { ...data, heat: { ...heat, level: 3 } };
  const cold = rotationLines(data, live);
  assert.equal(cold[0], "Quiet day, I'm hungry for plans");
  assert.ok(BUBBLE_COPY.explainers.includes(cold[1]), "an explainer comes second while cold");
  assert.equal(cold.indexOf("1 plan coming up") > cold.indexOf(cold[1]), true, "data lines follow the teaching");
  assert.equal(new Set(cold).size, cold.length, "no line twice");
  assert.equal(rotationLines(warm, live)[1], "1 plan coming up", "a warm circle keeps the data lines first");
  assert.equal(rotationLines({ ...warm, levelChanged: true }, live)[1] !== "1 plan coming up", true, "a fresh level change brings the explainers first");
  assert.ok(rotationLines(data, live).includes("One more meetup this week and I'm Medium"));
});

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

test("at heat 0 a quiet day is cosy and the taco naps; warmer circles and other reasons keep their mood", () => {
  assert.equal(heatReason("quiet", 0), "cosy");
  assert.equal(moodOfReason("cosy"), "sleepy", "cosy is sleepy, never sad");
  assert.equal(heatReason("quiet", 1), "quiet");
  for (const reason of ["today", "joined", "late", "maybe", "sad", "none"]) assert.equal(heatReason(reason, 0), reason, reason);
  assert.ok(moodLine("cosy")!.includes("Cosy"));
});

test("the rotation starts with the mood line, then the data lines, and falls back without a mood", () => {
  const data = { ...base, plans: [{}], reason: "quiet" };
  assert.deepEqual(rotationLines(data, live), ["Quiet day, I'm hungry for plans", "1 plan coming up"]);
  assert.deepEqual(rotationLines({ ...data, reason: "none" }, live), ["1 plan coming up"]);
  assert.deepEqual(rotationLines({ ...base, reason: "late" }, live), ["It's late, I'm sleepy 😴", "Nothing planned yet 👀"]);
  assert.deepEqual(rotationLines({ ...base, loaded: false, reason: "quiet" }, live), []);
  assert.deepEqual(rotationLines({ ...base, socials: undefined, plans: undefined, reason: "late" }, live), ["It's late, I'm sleepy 😴"]);
  for (const reason of ["today", "joined", "late", "maybe", "quiet", "cosy", "sad"]) {
    const text = moodLine(reason)!;
    assert.ok(text.length > 0 && !text.includes("\u2014"), reason);
  }
  assert.equal(moodLine("none"), null);
});

test("the next line walks the cycle and never repeats the current one unless it is alone", () => {
  const lines = ["mood", "a", "b"];
  assert.equal(nextLine(lines, "mood"), "a");
  assert.equal(nextLine(lines, "a"), "b");
  assert.equal(nextLine(lines, "b"), "mood");
  assert.equal(nextLine(lines, "gone"), "mood");
  assert.equal(nextLine(lines, ""), "mood");
  assert.equal(nextLine(["only"], "only"), "only");
  assert.equal(nextLine([], "x"), null);
  let at = "mood";
  for (let i = 0; i < 10; i++) {
    const next = nextLine(lines, at)!;
    assert.notEqual(next, at);
    at = next;
  }
});

test("a pet shows the mood line at most once every 20 seconds", () => {
  assert.equal(petLineAllowed(null, 5), true);
  assert.equal(petLineAllowed(1000, 20_999), false);
  assert.equal(petLineAllowed(1000, 21_000), true);
});

test("the bubble rotates every seven seconds", () => {
  assert.equal(ROTATE_MS, 7000);
});
