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

/** The date chip text: "Mon 14 Dec", or "Pick date" while none is set. */
export function dateChipLabel(date, today) {
  return shortDate(date, today) || PLAN_SHEET_COPY.pickDate;
}

/** The short text of a selected Pick tile: "31 Dec", which fits a small tile. */
export function pickTileText(date) {
  return shortDate(date, date).slice(4);
}

/** The time chip text: "20:00", or "Any time". */
export function timeChipLabel(time) {
  return /^\d{2}:\d{2}$/.test(time || "") ? time : PLAN_SHEET_COPY.anyTime;
}

/** The one chip that replaces date and time while the When panel is open: "Mon 14 Dec · 20:00". */
export function mergedChipLabel(date, time, today) {
  return `${dateChipLabel(date, today)} · ${timeChipLabel(time)}`;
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

/** Which inline fields start open, so a value already in a draft is never hidden. `v` holds what each field has now. */
export function initialPlanOpen(v) {
  return {
    when: Boolean(v.pollDate),
    end: Boolean(v.endUntil || v.endDay),
    repeat: Boolean(v.repeatKind && v.repeatKind !== "never"),
    link: Boolean(v.link),
    note: Boolean(v.description),
    photo: Boolean(v.hasPhoto),
    who: Number(v.invited) > 0,
  };
}
