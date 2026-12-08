import { shortDate } from "../when.js";
import { PLAN_SUMMARY_COPY } from "./plan-summary-copy.js";

/** Pure text for the Plan sheet's summary row. Nothing here touches the DOM. */

/** "19:00", "19:00–21:00", "19:00–Sun 14 Dec 02:00", or "Any time" without a start. */
export function timeText({ time, endTime, endDay, today }) {
  if (!time) return PLAN_SUMMARY_COPY.anyTime;
  if (!endTime) return time;
  const end = endDay ? `${shortDate(endDay, today)} ${endTime}` : endTime;
  return `${time}–${end}`;
}

/**
 * The row as `{ name, rest }`: the plan title ("" when empty) and "Fri 12 Dec · 19:00–21:00".
 * `date` and `endDay` are YYYY-MM-DD, `today` is the viewer's today, times are "HH:MM" or "".
 */
export function planSummary({ note, date, today, time, endTime, endDay }) {
  const rest = [shortDate(date, today), timeText({ time, endTime, endDay, today })].filter(Boolean);
  return { name: String(note ?? "").trim(), rest: rest.join(PLAN_SUMMARY_COPY.joiner) };
}
