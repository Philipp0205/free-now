import assert from "node:assert/strict";
import test from "node:test";
import { PLAN_SHEET_COPY } from "../public/js/plans/plan-sheet-copy.js";
import { TIME_PRESETS, audienceLabel, dateChipLabel, dayTiles, initialPlanOpen, mergedChipLabel, pickTileText, timeChipLabel, timeChoice } from "../public/js/plans/plan-sheet-logic.js";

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

test("the chips read as a short date and a time, or Any time", () => {
  assert.equal(dateChipLabel("2026-12-14", TODAY), "Mon 14 Dec");
  assert.equal(dateChipLabel("", TODAY), PLAN_SHEET_COPY.pickDate);
  assert.equal(timeChipLabel("20:00"), "20:00");
  assert.equal(timeChipLabel(""), "Any time");
  assert.equal(mergedChipLabel("2026-12-14", "20:00", TODAY), "Mon 14 Dec · 20:00");
  assert.equal(mergedChipLabel("2026-12-14", "", TODAY), "Mon 14 Dec · Any time");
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
  assert.deepEqual(initialPlanOpen({}), { when: false, end: false, repeat: false, link: false, note: false, photo: false, who: false });
  const open = initialPlanOpen({ pollDate: "2026-12-14", endUntil: "22:00", repeatKind: "weekly", link: "x.de", description: "hi", hasPhoto: true, invited: 2 });
  assert.deepEqual(open, { when: true, end: true, repeat: true, link: true, note: true, photo: true, who: true });
  assert.equal(initialPlanOpen({ repeatKind: "never" }).repeat, false);
});
