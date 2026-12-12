import assert from "node:assert/strict";
import test from "node:test";
import { PLAN_STEPS, audienceLabel, canAdvance, initialPlanOpen, nextStep, prevStep, stepHeaderText } from "../public/js/plans/plan-sheet-logic.js";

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
