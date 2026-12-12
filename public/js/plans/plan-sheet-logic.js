import { addDays, shortDate } from "../when.js";
import { PLAN_SHEET_COPY } from "./plan-sheet-copy.js";

/** Pure rules of the Plan sheet chips and When panel. Nothing here touches the DOM. */

export const TIME_PRESETS = ["18:00", "19:00", "20:00", "21:00", "22:00"];
const TILE_DAYS = 4;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** The 4 day tiles (today and the next 3 days) and whether the picked date is one of them. */
export function dayTiles(today, picked) {
  const tiles = Array.from({ length: TILE_DAYS }, (_, offset) => {
    const date = addDays(today, offset);
    const weekday = WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()];
    const day = Number(date.slice(8));
    return { date, weekday, day, name: `${weekday} ${day}`, selected: date === picked };
  });
  return { tiles, pickSelected: ISO.test(picked || "") && !tiles.some((tile) => tile.selected) };
}

/** The short text of a selected Pick tile: "31 Dec", which fits a small tile. */
export function pickTileText(date) {
  return shortDate(date, date).slice(4);
}

/** Which Time tile is selected: "any", a preset time, or "custom" (a typed time, or the Custom tile open). */
export function timeChoice(time, customOpen) {
  if (customOpen) return "custom";
  if (!time) return "any";
  return TIME_PRESETS.includes(time) ? time : "custom";
}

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
