import assert from "node:assert/strict";
import test from "node:test";
import { bubbleLines, petTeachLine, rotationLines, teachBoosted } from "../public/js/home/taco-bubble.js";
import { BUBBLE_COPY } from "../public/js/home/taco-bubble-copy.js";
import { heatAura } from "../public/js/home/taco-heat-art.js";
import { fedLine, heatLines, needLines, nextLevelLine, teachLines, weekdayOf } from "../public/js/home/taco-heat-lines.js";
import { fedSignature, fedSince, levelChanged, petMood, tummyOf } from "../public/js/home/taco-pet.js";

// Local times, like the browser. 2026-12-11 is a Friday.
const NOW = new Date(2026, 11, 11, 14).getTime();
const DAY = 24 * 60 * 60 * 1000;
const TUESDAY = new Date(2026, 11, 8, 9).getTime();
const heat = (over: Record<string, unknown> = {}) => ({
  level: 2, plansThisWeek: 0, lastMeetupAt: NOW - DAY, next: { name: "Spicy", at: 30 }, toNext: 14, praise: null, ...over,
});

test("two or more plans this week at heat 3 or more is sizzling", () => {
  assert.deepEqual(heatLines(heat({ level: 3, plansThisWeek: 3 }), NOW), ["3 plans this week, I'm sizzling 🔥"]);
  assert.deepEqual(heatLines(heat({ level: 3, plansThisWeek: 2 }), NOW), ["2 plans this week, I'm sizzling 🔥"]);
  assert.deepEqual(heatLines(heat({ level: 3, plansThisWeek: 1 }), NOW), []);
  assert.deepEqual(heatLines(heat({ level: 2, plansThisWeek: 5 }), NOW), []);
});

test("no meetup for 3 days says it is cold, with the weekday and no name", () => {
  assert.deepEqual(heatLines(heat({ lastMeetupAt: TUESDAY }), NOW), ["Nobody's been out since Tuesday… a bit cold here"]);
  assert.deepEqual(heatLines(heat({ lastMeetupAt: null }), NOW), ["It's been quiet lately, getting a bit cold here"]);
  assert.deepEqual(heatLines(heat({ lastMeetupAt: NOW - 3 * DAY }), NOW), [], "exactly 3 days is not yet cold");
  assert.equal(weekdayOf(TUESDAY), "Tuesday");
  const cold = heatLines(heat({ lastMeetupAt: TUESDAY, praise: null }), NOW).join(" ");
  assert.ok(!/Bea/.test(cold));
});

test("the next-level line says one more meetup or a couple, with the level name, and nothing at the top", () => {
  assert.equal(nextLevelLine(heat({ toNext: 10 })), "One more meetup this week and I'm Spicy");
  assert.equal(nextLevelLine(heat({ toNext: 1 })), "One more meetup this week and I'm Spicy");
  assert.equal(nextLevelLine(heat({ toNext: 11 })), "A couple more meetups and I'm Spicy");
  assert.equal(nextLevelLine(heat({ toNext: 31 })), null, "too far to say");
  assert.equal(nextLevelLine(heat({ level: 6, next: null, toNext: 0 })), null, "nothing above the top");
  assert.deepEqual(heatLines(heat({ toNext: 1 }), NOW), [], "it is a teach line, not a heat line");
});

test("the host of a good meetup is praised by first name and weekday", () => {
  assert.deepEqual(heatLines(heat({ praise: { name: "Bea", at: new Date(2026, 11, 11, 19).getTime() } }), NOW), ["Bea got everyone out on Friday"]);
});

test("no heat, no heat lines; the teach lines join the other bubble lines, praise stays last", () => {
  for (const none of [undefined, null, {}]) assert.deepEqual([heatLines(none as any, NOW), teachLines(none as any)], [[], []]);
  const data = { loaded: true, meId: "me", socials: [] as any[], plans: [{}], heat: heat({ toNext: 4 }), now: NOW };
  assert.deepEqual(bubbleLines(data, () => false), ["1 plan coming up", ...BUBBLE_COPY.explainers, "One more meetup this week and I'm Spicy"]);
});

test("a hungry tummy (under 45) adds the need line; a fuller one does not", () => {
  assert.deepEqual(needLines(heat({ tummy: 10 })), ["I'm getting hungry, a meetup would fill me up"]);
  assert.deepEqual(needLines(heat({ tummy: 44 })).length, 1);
  assert.deepEqual(needLines(heat({ tummy: 45 })), []);
  assert.deepEqual(needLines(heat()), [], "no tummy from the server, no need");
  assert.ok(teachLines(heat({ tummy: 0 })).includes(BUBBLE_COPY.hungry));
});

test("the explainers are first person, never name anyone and never use an em dash", () => {
  assert.deepEqual(BUBBLE_COPY.explainers.length, 5);
  const all = teachLines(heat({ tummy: 0, lastMeetupAt: TUESDAY, praise: { name: "Bea", at: TUESDAY } }));
  for (const line of all) assert.ok(!/Bea|Ana|Cy|Dan/.test(line) && !line.includes("\u2014"), line);
  const inactive = heat({ tummy: 0, lastMeetupAt: TUESDAY, praise: null, inactive: [{ name: "Dan" }] });
  for (const line of [...teachLines(inactive), ...heatLines(inactive, NOW)]) assert.ok(!line.includes("Dan"), line);
});

test("teaching is boosted at heat 0 and 1 or right after a level change, and not otherwise", () => {
  const options = { loaded: true, socials: [] as any[], plans: [] as any[], now: NOW };
  const teach = teachLines(heat({ level: 4, tummy: 80 }));
  const lowData = { ...options, heat: heat({ level: 1, tummy: 80 }) };
  const warmData = { ...options, heat: heat({ level: 4, tummy: 80 }) };
  assert.equal(teachBoosted(lowData), true);
  assert.equal(teachBoosted(warmData), false);
  assert.equal(teachBoosted({ ...warmData, levelChanged: true }), true);
  const live = () => false;
  assert.ok(BUBBLE_COPY.explainers.includes(rotationLines(lowData, live)[0]), "a cold circle starts the rotation with a teach line");
  assert.ok(teach.includes(rotationLines({ ...warmData, levelChanged: true }, live)[0]), "so does a fresh level change");
  assert.equal(rotationLines(warmData, live)[0], "Nothing planned yet 👀", "no boost: the regular lines come first");
  assert.ok(rotationLines(warmData, live).includes("A couple more meetups and I'm Spicy"), "the teach lines are still in the rotation");
});

test("a pet says what it needs, else an explainer or its next level", () => {
  assert.equal(petTeachLine(heat({ tummy: 5 }), 0.5), BUBBLE_COPY.hungry);
  assert.ok(BUBBLE_COPY.explainers.includes(petTeachLine(heat({ tummy: 90, toNext: 0, next: null }), 0.3)!));
  assert.equal(petTeachLine(heat({ tummy: 90 }), 0.999), "A couple more meetups and I'm Spicy");
  assert.equal(petTeachLine(null, 0.5), null);
});

test("what fed the circle: a meetup, a plan or a poll answer since the last look; the first load is silent", () => {
  const base = { meetupsThisWeek: 1, plansThisWeek: 2, pollsThisWeek: 3, lastMeetupAt: 1000 };
  const saved = fedSignature(base);
  assert.equal(fedSince(null, base), null, "first load");
  assert.equal(fedSince(saved, base), null, "same as before");
  assert.equal(fedSince(saved, { ...base, lastMeetupAt: 2000, meetupsThisWeek: 2 }), "meetup");
  assert.equal(fedSince(saved, { ...base, plansThisWeek: 3 }), "plan");
  assert.equal(fedSince(saved, { ...base, pollsThisWeek: 4 }), "poll");
  assert.equal(fedSince(saved, { ...base, meetupsThisWeek: 0, plansThisWeek: 1, pollsThisWeek: 0 }), null, "things aging out is not food");
  assert.equal(fedSince(saved, { ...base, lastMeetupAt: 2000, plansThisWeek: 3 }), "meetup", "a meetup beats a plan");
  assert.equal(fedSince(saved, undefined), null);
  assert.equal(fedLine("meetup", { lastMeetupAt: new Date(2026, 11, 11, 19).getTime() }), "Fed and happy after Friday 🌮");
  assert.equal(fedLine("plan", base), "A new plan! Yum");
  assert.equal(fedLine("nothing", base), null);
});

test("the level change is seen against the saved level, and a first look is no change", () => {
  assert.equal(levelChanged(undefined, { level: 2 }), false);
  assert.equal(levelChanged(2, { level: 2 }), false);
  assert.equal(levelChanged(1, { level: 2 }), true);
  assert.equal(levelChanged(3, { level: 2 }), true);
});

test("the pet mood follows the tummy: sleepy, content, happy, ecstatic, never sad", () => {
  const cases: Array<[number, string]> = [[0, "sleepy"], [14, "sleepy"], [15, "content"], [44, "content"], [45, "happy"], [79, "happy"], [80, "ecstatic"], [100, "ecstatic"]];
  for (const [tummy, mood] of cases) assert.equal(petMood(tummy), mood, String(tummy));
  assert.equal(petMood(null), null);
  assert.equal(tummyOf({ tummy: 250 }), 100);
  assert.equal(tummyOf({ tummy: -5 }), 0);
  assert.equal(tummyOf({}), null);
  assert.equal(tummyOf(undefined), null);
});

test("the heat aura has flames and sparkles at heat 5 and 6 only, more at 6", () => {
  const count = (svg: string, name: string) => (svg.match(new RegExp(`class="${name}"`, "g")) ?? []).length;
  for (const level of [0, 1, 2, 3, 4, 99, -1]) assert.equal(heatAura(level), "", `level ${level}`);
  assert.ok(count(heatAura(5), "t-heat-flame") >= 1 && count(heatAura(5), "t-heat-spark") >= 1);
  assert.ok(count(heatAura(6), "t-heat-flame") > count(heatAura(5), "t-heat-flame"));
  assert.ok(count(heatAura(6), "t-heat-spark") > count(heatAura(5), "t-heat-spark"));
});
