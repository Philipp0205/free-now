import { addDays, clockText, shortDate, zonedParts } from "../when.js";
import { END_COPY } from "./event-end-copy.js";

/** How many days after its start an event may end. Same as MAX_SPAN_DAYS on the server. */
export const END_MAX_DAYS = 30;

/** A fresh end draft: no end clock, same-day end date ("" means the start day), nothing touched yet. */
export function emptyEnd() {
  return { until: "", day: "", touched: false, dayTouched: false, error: "" };
}

/** The last day of a social that ends after the day it starts, or "". */
function socialEndDay(item, tz) {
  const start = item.startsAt ?? item.createdAt;
  if (!item.endsAt || !start) return "";
  const end = zonedParts(item.endsAt, tz).day;
  return end > zonedParts(start, tz).day ? end : "";
}

/** The draft for an existing event: its end as a clock and end date in `tz`, untouched. */
export function endFromItem(item, tz = "Europe/Berlin") {
  const draft = emptyEnd();
  if (!item) return draft;
  const day = item.forDate ? item.endsOn || "" : socialEndDay(item, tz);
  if (!item.endsAt) return { ...draft, day };
  const part = zonedParts(item.endsAt, tz);
  return { ...draft, until: clockText(part.hour, part.minute), day };
}

/**
 * What to send for the end. An untouched draft sends nothing, so the server keeps the end as it is.
 * An empty clock sends null to clear the end; a filled one sends the clock. A later end date goes as endsOn,
 * and a cleared one as null.
 */
export function endPayload(draft) {
  if (!draft?.touched && !draft?.dayTouched) return {};
  const body = { endsAt: draft.until || null };
  if (draft.day || draft.dayTouched) body.endsOn = draft.day || null;
  return body;
}

/**
 * The end date for a start day: a date before the start moves to the start day (""), as does one that
 * equals it. Returns true when the draft changed.
 */
export function fitEndDay(draft, startDay) {
  if (!draft?.day || !startDay || draft.day > startDay) return false;
  Object.assign(draft, { day: "", dayTouched: true });
  return true;
}

/** The last allowed end date for a start day. */
export function endMaxDay(startDay) {
  return addDays(startDay, END_MAX_DAYS);
}

/**
 * The problem with the draft, or "". `start` is the start clock ("HH:MM") when there is one.
 * A plan needs a start for any end time (`needsStart`); a social starts now when it has none.
 * An end date on a later day does not have to come after the start clock, but a timed event needs an end time with it.
 */
export function endError(draft, start = "", needsStart = false) {
  if (!draft?.until) return draft?.day && (!needsStart || start) ? END_COPY.needsEndTime : "";
  if (needsStart && !start) return END_COPY.needsStart;
  if (!/^\d{2}:\d{2}$/.test(draft.until)) return END_COPY.pickEnd;
  return start && !draft.day && draft.until <= start ? END_COPY.afterStart : "";
}

/** The days an event is on, first to last inclusive. One day when it has no later end. */
export function eventDays(first, last) {
  if (!first || !last || last <= first) return [first];
  const days = [];
  for (let day = first; day <= last && days.length <= END_MAX_DAYS; day = addDays(day, 1)) days.push(day);
  return days;
}

/** Clock text ("HH:MM") of an instant in `tz`. */
function clockOf(ms, tz) {
  const part = zonedParts(ms, tz);
  return clockText(part.hour, part.minute);
}

/** The start clock of a social: its start, "Now" while live without one, else when it was posted. */
function socialStart(item, now, tz) {
  if (item.startsAt) return clockOf(item.startsAt, tz);
  const ended = Number(item.endsAt) <= now || Number(item.expiresAt) <= now;
  return ended ? clockOf(item.createdAt, tz) : END_COPY.now;
}

/** The end of a social's range: a clock, or "Sun 7 Dec 16:00" when it ends on a later day. */
function socialEnd(item, now, tz) {
  const endDay = socialEndDay(item, tz);
  return endDay ? `${shortDate(endDay, zonedParts(now, tz).day)} ${clockOf(item.endsAt, tz)}` : clockOf(item.endsAt, tz);
}

/**
 * "19:00 - 22:00" for an event with an end, "" without one. Clocks follow `tz`.
 * A plan over several days shows its clocks only (its dates are in whenLabel); a social that ends on a later day names that day.
 */
export function eventRange(kind, item, now = Date.now(), tz = "Europe/Berlin") {
  if (!item?.endsAt) return "";
  const start = kind === "plan" ? item.time : socialStart(item, now, tz);
  if (!start) return "";
  return `${start} - ${kind === "plan" ? clockOf(item.endsAt, tz) : socialEnd(item, now, tz)}`;
}
