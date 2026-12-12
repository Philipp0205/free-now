import { PLAN_SHEET_COPY } from "./plan-sheet-copy.js";

/** Pure rules of the Plan sheet chips and When panel. Nothing here touches the DOM. */

/** The audience chip text: "Everyone" when nobody is picked, else "2 people". */
export function audienceLabel(count) {
  return count > 0 ? PLAN_SHEET_COPY.people(count) : PLAN_SHEET_COPY.everyone;
}

/** Which inline fields of step 3 start open, so a value already in a draft is never hidden. `v` holds what each field has now. */
export function initialPlanOpen(v) {
  return {
    end: Boolean(v.endUntil || v.endDay),
    repeat: Boolean(v.repeatKind && v.repeatKind !== "never"),
    who: Number(v.invited) > 0,
  };
}

export const PLAN_STEPS = 3;

/** The step after `step`, or the same one at the last step. */
export function nextStep(step) {
  return Math.min(step + 1, PLAN_STEPS);
}

/** The step before `step`, or the same one at the first step. */
export function prevStep(step) {
  return Math.max(step - 1, 1);
}

/** Whether Next may leave `step`. Step 1 needs a name; the later steps are checked by the date rules. */
export function canAdvance(step, title) {
  return step !== 1 || String(title || "").trim() !== "";
}

/** The header text: "New plan · 1 of 3" on step 1, then "<title> · 2 of 3" (or "New plan" when the title is empty). */
export function stepHeaderText(step, title) {
  const name = String(title || "").trim();
  const text = step === 1 || !name ? PLAN_SHEET_COPY.title : name;
  return PLAN_SHEET_COPY.stepText(text, step, PLAN_STEPS);
}
