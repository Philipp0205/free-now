import { HttpError } from "./http.js";
import { addDays, isCalendarDate, zonedDateTime } from "./time.js";

export type LegacyRecurrence = "weekly" | "biweekly" | "monthly";

/** A repeat rule. Stored as JSON in plans.recurrence. Dates are local calendar days. */
export type RepeatRule = {
  freq: "daily" | "weekly" | "monthly";
  interval: number;
  start: string;
  /** Weekly: 0=Sun..6=Sat, sorted, unique. */
  byDay?: number[];
  /** Monthly by day of the month. */
  monthDay?: number;
  /** Monthly by weekday: 1..4 or -1 for the last, with `weekday`. */
  nth?: 1 | 2 | 3 | 4 | -1;
  weekday?: number;
  /** At most one end. `until` is inclusive. `count` is total occurrences from `start`. */
  until?: string;
  count?: number;
};

const LEGACY: readonly string[] = ["weekly", "biweekly", "monthly"];
const COMMON = ["freq", "interval", "start", "until", "count"];

function fail(): never {
  throw new HttpError(400, "Repeats must be never or a valid repeat rule");
}

function int(value: unknown, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) fail();
  return value;
}

function day(value: unknown): string {
  if (typeof value !== "string" || !isCalendarDate(value)) fail();
  return value;
}

/** The weekday, 0=Sun..6=Sat, of a calendar day. */
export function weekdayOf(iso: string): number {
  const [year, month, dom] = iso.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, dom)).getUTCDay();
}

function legacyRule(token: LegacyRecurrence, anchor: string): RepeatRule {
  if (token === "monthly") return { freq: "monthly", interval: 1, start: anchor, monthDay: Number(anchor.slice(8, 10)) };
  return { freq: "weekly", interval: token === "biweekly" ? 2 : 1, start: anchor, byDay: [weekdayOf(anchor)] };
}

/** The "what repeats on which days" part of a rule, checked and put in one fixed shape. */
function readPattern(raw: Record<string, unknown>, freq: RepeatRule["freq"]): Partial<RepeatRule> {
  if (freq === "daily") return {};
  if (freq === "weekly") {
    if (!Array.isArray(raw.byDay) || raw.byDay.length === 0 || raw.byDay.length > 7) fail();
    const days = raw.byDay.map((value) => int(value, 0, 6));
    return { byDay: [...new Set(days)].sort((a, b) => a - b) };
  }
  if (raw.monthDay !== undefined) return { monthDay: int(raw.monthDay, 1, 31) };
  const nth = int(raw.nth, -1, 4);
  if (nth === 0) fail();
  return { nth: nth as 1 | 2 | 3 | 4 | -1, weekday: int(raw.weekday, 0, 6) };
}

function readRule(raw: Record<string, unknown>, anchor: string): RepeatRule {
  if (raw.freq !== "daily" && raw.freq !== "weekly" && raw.freq !== "monthly") fail();
  const freq = raw.freq as RepeatRule["freq"];
  const allowed = [...COMMON, ...(freq === "weekly" ? ["byDay"] : freq === "monthly" ? (raw.monthDay === undefined ? ["nth", "weekday"] : ["monthDay"]) : [])];
  if (Object.keys(raw).some((key) => !allowed.includes(key))) fail();
  const rule: RepeatRule = {
    freq,
    interval: int(raw.interval, 1, 99),
    start: raw.start === undefined ? anchor : day(raw.start),
    ...readPattern(raw, freq),
  };
  if (raw.until !== undefined && raw.count !== undefined) fail();
  if (raw.until !== undefined) rule.until = day(raw.until);
  if (raw.count !== undefined) rule.count = int(raw.count, 1, 999);
  return rule;
}

/**
 * Reads a repeat rule from a request body, the one strict check for create, edit and the agent API.
 * Undefined means the field was left out, null means off (also "never" and ""). A legacy token
 * (weekly, biweekly, monthly) becomes a rule on `anchor`. Anything else invalid is a 400.
 */
export function readRecurrence(raw: unknown, anchor = "2000-01-03"): RepeatRule | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null || raw === "never" || raw === "") return null;
  if (typeof raw === "string" && LEGACY.includes(raw)) return legacyRule(raw as LegacyRecurrence, anchor);
  if (raw && typeof raw === "object" && !Array.isArray(raw)) return readRule(raw as Record<string, unknown>, anchor);
  return fail();
}

/** A stored rule, or null for NULL or text that is not a rule. */
export function parseStoredRule(text: string | null): RepeatRule | null {
  if (!text || !text.startsWith("{")) return null;
  try {
    return readRule(JSON.parse(text) as Record<string, unknown>, "2000-01-03");
  } catch {
    return null;
  }
}

/** Socials never repeat. Anything other than off is a 400. */
export function rejectSocialRecurrence(raw: unknown): void {
  if (readRecurrence(raw)) throw new HttpError(400, "Only plans can repeat");
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

const pad = (value: number, size = 2) => String(value).padStart(size, "0");
const fromParts = (year: number, month: number, dom: number) => `${pad(year, 4)}-${pad(month)}-${pad(dom)}`;

/** The day a monthly rule lands on in one month. A day past the month's end falls back to its last day. */
function monthlyDate(rule: RepeatRule, year: number, month: number): string {
  const last = daysInMonth(year, month);
  if (rule.monthDay !== undefined) return fromParts(year, month, Math.min(rule.monthDay, last));
  const weekday = rule.weekday as number;
  if (rule.nth === -1) {
    const lastWeekday = weekdayOf(fromParts(year, month, last));
    return fromParts(year, month, last - ((lastWeekday - weekday + 7) % 7));
  }
  const firstWeekday = weekdayOf(fromParts(year, month, 1));
  return fromParts(year, month, 1 + ((weekday - firstWeekday + 7) % 7) + 7 * ((rule.nth as number) - 1));
}

/** Every date the rule would land on from `start`, in order, before until or count. */
function* candidates(rule: RepeatRule): Generator<string> {
  if (rule.freq === "daily") {
    for (let step = 0; ; step += 1) yield addDays(rule.start, step * rule.interval);
  }
  if (rule.freq === "weekly") {
    // Weeks are Monday-based and counted from the week of the start.
    const monday = addDays(rule.start, -((weekdayOf(rule.start) + 6) % 7));
    const offsets = (rule.byDay ?? []).map((value) => (value + 6) % 7).sort((a, b) => a - b);
    for (let step = 0; ; step += 1) {
      for (const offset of offsets) {
        const date = addDays(monday, step * rule.interval * 7 + offset);
        if (date >= rule.start) yield date;
      }
    }
  }
  const [year, month] = rule.start.split("-").map(Number);
  for (let step = 0; ; step += 1) {
    const index = year * 12 + (month - 1) + step * rule.interval;
    const date = monthlyDate(rule, Math.floor(index / 12), (index % 12) + 1);
    if (date >= rule.start) yield date;
  }
}

/** First occurrence strictly after `after` (or on or after `rule.start` when `after` is null), or null once it ends. */
function scan(rule: RepeatRule, after: string | null): string | null {
  let seen = 0;
  for (const date of candidates(rule)) {
    seen += 1;
    if ((rule.count !== undefined && seen > rule.count) || (rule.until !== undefined && date > rule.until)) return null;
    if (after === null || date > after) return date;
  }
  return null;
}

/** The first occurrence strictly after `after`. Null when until or count is used up. Calendar days only. */
export function nextOccurrence(rule: RepeatRule, after: string): string | null {
  return scan(rule, after);
}

/** The first occurrence on or after `rule.start`. */
export function firstOccurrence(rule: RepeatRule): string | null {
  return scan(rule, null);
}

/**
 * Anchors a rule on a chosen day: the plan date snaps forward to the first occurrence on or after it,
 * and that becomes the rule's start. A rule with no occurrence left (until too early) is a 400.
 */
export function anchorRule(rule: RepeatRule, chosen: string): { rule: RepeatRule; date: string } {
  // A weekly rule counts its weeks from the nearest picked weekday, so every 2 weeks on Mon from a Wednesday is next Monday.
  let start = chosen;
  while (rule.freq === "weekly" && !rule.byDay?.includes(weekdayOf(start))) start = addDays(start, 1);
  const date = firstOccurrence({ ...rule, start });
  if (!date) throw new HttpError(400, "That repeat ends before its first day");
  return { rule: { ...rule, start: date }, date };
}

/**
 * End instant for the next occurrence: the old length (end minus the old start) added to the new day's
 * local start. Local start times are used, never a fixed ms day, so a DST change keeps 15:00-17:00 local.
 */
export function nextEndsAt(
  endsAt: number | null,
  oldDate: string,
  newDate: string,
  atTime: string | null,
  tz: string,
): number | null {
  if (endsAt == null) return null;
  const clock = atTime ?? "00:00";
  const length = endsAt - zonedDateTime(oldDate, clock, tz);
  return zonedDateTime(newDate, clock, tz) + length;
}
