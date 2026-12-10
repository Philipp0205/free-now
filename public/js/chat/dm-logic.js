/** Pure helpers for the Messages inbox. No DOM and no state. */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** A short age for an inbox row: the given label for the first minute, then "5m", "3h", "2d". */
export function shortAgo(ts, now, nowLabel) {
  const gap = Math.max(0, now - Number(ts || 0));
  if (gap < MINUTE) return nowLabel;
  if (gap < HOUR) return `${Math.round(gap / MINUTE)}m`;
  if (gap < DAY) return `${Math.round(gap / HOUR)}h`;
  return `${Math.round(gap / DAY)}d`;
}

/** The count a badge shows: nothing for zero, 9+ past nine. */
export function badgeText(count) {
  if (!count) return "";
  return count > 9 ? "9+" : String(count);
}
