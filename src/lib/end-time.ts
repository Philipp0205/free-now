import { HttpError } from "./http.js";
import { daysBetween, isCalendarDate, isoDate, zonedDateTime } from "./time.js";

/** What the client asked for. Undefined (not returned here) means the body did not mention an end. */
export type EndSpec = null | { clock: string } | { instant: number } | { minutes: number };

/** How many days after its start an event may end. */
const MAX_SPAN_DAYS = 30;
const has = (body: Record<string, unknown>, key: string) => Object.prototype.hasOwnProperty.call(body, key);

/** Reads endsAt (HH:MM, epoch ms, or null to clear) or durationMin (1..1440). Undefined when neither is in the body. */
export function readEnd(body: Record<string, unknown>): EndSpec | undefined {
  const hasEnd = has(body, "endsAt");
  const hasDuration = has(body, "durationMin");
  if (hasEnd && hasDuration && body.endsAt != null && body.durationMin != null) {
    throw new HttpError(400, "Send either an end time or a duration, not both.");
  }
  if (!hasEnd && !hasDuration) return undefined;
  if (body.durationMin != null) return { minutes: readMinutes(body.durationMin) };
  if (body.endsAt == null || body.endsAt === "") return null;
  if (typeof body.endsAt === "string") {
    if (!/^\d{2}:\d{2}$/.test(body.endsAt) || Number(body.endsAt.slice(0, 2)) > 23 || Number(body.endsAt.slice(3, 5)) > 59) {
      throw new HttpError(400, "Pick a valid end time, like 22:00.");
    }
    return { clock: body.endsAt };
  }
  const instant = Number(body.endsAt);
  if (!Number.isFinite(instant)) throw new HttpError(400, "Pick a valid end time, like 22:00.");
  return { instant };
}

function readMinutes(value: unknown): number {
  const minutes = Number(value);
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 24 * 60) {
    throw new HttpError(400, "Pick a length between 1 minute and 24 hours.");
  }
  return minutes;
}

/** The end instant for a spec, measured from `start`. `endDay` is the day a clock end lands on (default: the start's day). */
export function resolveEnd(spec: Exclude<EndSpec, null>, start: number, now: number, tz: string, endDay?: string): number {
  let end: number;
  if ("minutes" in spec) end = start + spec.minutes * 60_000;
  else if ("instant" in spec) end = spec.instant;
  else end = zonedDateTime(endDay ?? isoDate(start, tz), spec.clock, tz);
  end = Math.round(end / 60_000) * 60_000;
  if (end <= start) throw new HttpError(400, "The end must be after the start.");
  if (end <= now) throw new HttpError(400, "Pick an end time that is still ahead.");
  if (daysBetween(isoDate(start, tz), isoDate(end, tz)) > MAX_SPAN_DAYS) throw spanError();
  return end;
}

function spanError(): HttpError {
  return new HttpError(400, `An event can run for at most ${MAX_SPAN_DAYS} days.`);
}

/** Reads endsOn (YYYY-MM-DD, or null to clear). Undefined when the body does not mention it. */
export function readEndsOn(body: Record<string, unknown>): string | null | undefined {
  if (!has(body, "endsOn")) return undefined;
  const value = body.endsOn;
  if (value == null || value === "") return null;
  if (typeof value !== "string" || !isCalendarDate(value)) throw new HttpError(400, "Pick a valid end date.");
  return value;
}

/** The last day of a plan, or null for a single day. Checks it is not before the start and within the span cap. */
function checkEndsOn(endsOn: string | null | undefined, forDate: string): string | null {
  if (!endsOn) return null;
  if (endsOn < forDate) throw new HttpError(400, "The end date can't be before the start date.");
  if (endsOn === forDate) return null;
  if (daysBetween(forDate, endsOn) > MAX_SPAN_DAYS) throw spanError();
  return endsOn;
}

/**
 * A social's end instant: a clock lands on endsOn (default: the start's day). Undefined when there is
 * no end to resolve. An end date on a later day needs an end time.
 */
export function resolveSocialEnd(
  spec: Exclude<EndSpec, null> | undefined,
  endsOn: string | null | undefined,
  anchor: number,
  now: number,
  tz: string,
): number | undefined {
  const day = checkEndsOn(endsOn, isoDate(anchor, tz));
  if (spec) return resolveEnd(spec, anchor, now, tz, day ?? undefined);
  if (day) throw new HttpError(400, "Add an end time to end on another day.");
  return undefined;
}

export type PlanSpan = { endsAt: number | null; endsOn: string | null };

/**
 * A plan's end from an optional end clock/instant/duration and an optional end date.
 * A clock lands on the end date (default: the plan's day). An all-day plan may have only an end date.
 * A timed plan that runs past its day needs an end time.
 */
export function resolvePlanSpan(
  spec: EndSpec | undefined,
  endsOn: string | null | undefined,
  forDate: string,
  atTime: string | null,
  now: number,
  tz: string,
): PlanSpan {
  const lastDay = checkEndsOn(endsOn, forDate);
  if (!spec) {
    if (lastDay && atTime) throw new HttpError(400, "Add an end time to end on another day.");
    return { endsAt: null, endsOn: lastDay };
  }
  if (!atTime) throw new HttpError(400, "Set a start time to add an end.");
  const endsAt = resolveEnd(spec, zonedDateTime(forDate, atTime, tz), now, tz, lastDay ?? forDate);
  const endDay = isoDate(endsAt, tz);
  return { endsAt, endsOn: endDay > forDate ? endDay : null };
}

/**
 * Where a plan's end lands after the day or time moved: the same length after the new start.
 * Null when the plan lost its time.
 */
export function shiftPlanEnd(
  endsAt: number,
  from: { forDate: string; atTime: string },
  to: { forDate: string; atTime: string | null },
  tz: string,
): number | null {
  if (!to.atTime) return null;
  const length = endsAt - zonedDateTime(from.forDate, from.atTime, tz);
  return zonedDateTime(to.forDate, to.atTime, tz) + length;
}

