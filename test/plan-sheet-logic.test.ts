import assert from "node:assert/strict";
import test from "node:test";
import { PLAN_STEPS, TIME_PRESETS, audienceLabel, canAdvance, dayTiles, initialPlanOpen, nextStep, pickTileText, prevStep, stepHeaderText, timeChoice } from "../public/js/plans/plan-sheet-logic.js";

const TODAY = "2026-12-11";

test("the day tiles are today and the next 3 days, with the picked one selected", () => {
  const { tiles, pickSelected } = dayTiles(TODAY, "2026-12-12");
  assert.deepEqual(tiles.map((tile) => tile.name), ["Fri 11", "Sat 12", "Sun 13", "Mon 14"]);
  assert.deepEqual(tiles.map((tile) => tile.selected), [false, true, false, false]);
  assert.equal(pickSelected, false);
});

test("a date outside the 4 tiles selects the Pick tile, and an empty date selects nothing", () => {
  assert.equal(dayTiles(TODAY, "2026-12-20").pickSelected, true);
  assert.equal(dayTiles(TODAY, "2026-12-20").tiles.some((tile) => tile.selected), false);
  assert.equal(dayTiles(TODAY, "").pickSelected, false);
  assert.equal(dayTiles("2026-12-30", "2027-01-01").tiles[3].name, "Sat 2");
});

test("the selected Pick tile shows the day and month only", () => {
  assert.equal(pickTileText("2026-12-31"), "31 Dec");
  assert.equal(pickTileText("2027-01-02"), "2 Jan");
});

test("the selected time tile is Any time, a preset, or Custom", () => {
  assert.deepEqual(TIME_PRESETS, ["18:00", "19:00", "20:00", "21:00", "22:00"]);
  assert.equal(timeChoice("", false), "any");
  assert.equal(timeChoice("20:00", false), "20:00");
  assert.equal(timeChoice("20:15", false), "custom");
  assert.equal(timeChoice("20:00", true), "custom");
  assert.equal(timeChoice("", true), "custom");
});

test("the audience chip says Everyone until friends are picked", () => {
  assert.equal(audienceLabel(0), "Everyone");
  assert.equal(audienceLabel(1), "1 person");
  assert.equal(audienceLabel(2), "2 people");
});

test("a part that already holds a value starts open", () => {
  assert.deepEqual(initialPlanOpen({}), { end: false, repeat: false, who: false });
  const open = initialPlanOpen({ endUntil: "22:00", repeatKind: "weekly", invited: 2 });
  assert.deepEqual(open, { end: true, repeat: true, who: true });
  assert.equal(initialPlanOpen({ repeatKind: "never" }).repeat, false);
});

test("the steps run 1 to 3 and stop at both ends", () => {
  assert.equal(PLAN_STEPS, 3);
  assert.deepEqual([1, 2, 3].map(nextStep), [2, 3, 3]);
  assert.deepEqual([1, 2, 3].map(prevStep), [1, 1, 2]);
});

test("Next on step 1 needs a name, later steps do not", () => {
  assert.equal(canAdvance(1, ""), false);
  assert.equal(canAdvance(1, "   "), false);
  assert.equal(canAdvance(1, undefined), false);
  assert.equal(canAdvance(1, " Pizza "), true);
  assert.equal(canAdvance(2, ""), true);
});

test("the header says New plan on step 1, then the plan name", () => {
  assert.equal(stepHeaderText(1, "Pizza night"), "New plan · 1 of 3");
  assert.equal(stepHeaderText(2, "Pizza night"), "Pizza night · 2 of 3");
  assert.equal(stepHeaderText(3, "  Pizza night "), "Pizza night · 3 of 3");
  assert.equal(stepHeaderText(2, "  "), "New plan · 2 of 3");
});
