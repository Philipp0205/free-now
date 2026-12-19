import type { DatabaseSync } from "node:sqlite";
import { getPlan, getSocial, type PlanRow, type SocialRow } from "../db.js";
import { isoDate, zonedDateTime } from "../lib/time.js";

type PlanTimes = Pick<PlanRow, "for_date" | "ends_on" | "at_time" | "ends_at" | "ended_at">;
type SocialTimes = Pick<SocialRow, "expires_at" | "starts_at">;

/** Over: the host ended it, its last day is before today, or its end time has passed. A multi-day plan still on today is not over. */
export function isPlanOver(plan: PlanTimes, now: number, tz: string): boolean {
  return isPlanOverOn(plan, now, isoDate(now, tz));
}

/** Same as isPlanOver, for a caller that already has today's date in the app zone. */
export function isPlanOverOn(plan: PlanTimes, now: number, today: string): boolean {
  if (plan.ended_at != null) return true;
  if ((plan.ends_on ?? plan.for_date) < today) return true;
  return plan.ends_at != null && plan.ends_at <= now;
}

/** Cancelled: the host ended the plan before it started. Ended later, it happened. */
export function isPlanCancelled(plan: PlanTimes, tz: string): boolean {
  return plan.ended_at != null && plan.ended_at < zonedDateTime(plan.for_date, plan.at_time ?? "00:00", tz);
}

export function isSocialOver(social: SocialTimes, now: number): boolean {
  return social.expires_at <= now;
}

/** Cancelled: over, and it ended no later than its starts_at. A free-now post (no starts_at) started when it was made, so it happened. */
export function isSocialCancelled(social: SocialTimes, now: number): boolean {
  return isSocialOver(social, now) && social.starts_at != null && social.expires_at <= social.starts_at;
}

export type EventState = "live" | "over" | "cancelled" | "gone";

/** Where one event stands right now. A deleted row is "gone". */
export function eventState(db: DatabaseSync, kind: "plan" | "social", id: string, now: number, tz: string): EventState {
  const row = kind === "plan" ? getPlan(db, id) : getSocial(db, id);
  if (!row) return "gone";
  if (kind === "plan") {
    const plan = row as PlanRow;
    if (isPlanCancelled(plan, tz)) return "cancelled";
    return isPlanOver(plan, now, tz) ? "over" : "live";
  }
  const social = row as SocialRow;
  if (isSocialCancelled(social, now)) return "cancelled";
  return isSocialOver(social, now) ? "over" : "live";
}

/** True when nobody can reach the event's chat any more: it was cancelled or deleted. */
export function isRemoved(db: DatabaseSync, kind: "plan" | "social", id: string, now: number, tz: string): boolean {
  const state = eventState(db, kind, id, now, tz);
  return state === "cancelled" || state === "gone";
}

/** Alert kinds whose ref_id is an event id. The "ended" and "removed" notices are not here: they stay. */
const EVENT_ALERT_KINDS = new Set(["social", "reply", "social-start", "plan", "plan-reply", "plan-proposal", "plan-change", "plan-remind", "plan-moment", "join", "arrived"]);

/** Keeps an alert unless its event is over or gone. A chat alert of an event that merely ended stays. */
export function alertKeeper(db: DatabaseSync, now: number, tz: string): (row: { kind: string; ref_id: string | null }) => boolean {
  return (row) => {
    if (!row.ref_id) return true;
    if (row.kind === "chat") {
      const [kind, id] = row.ref_id.split(":");
      return (kind !== "plan" && kind !== "social") || !isRemoved(db, kind, id ?? "", now, tz);
    }
    if (!EVENT_ALERT_KINDS.has(row.kind)) return true;
    const plan = getPlan(db, row.ref_id);
    if (plan) return !isPlanOver(plan, now, tz);
    const social = getSocial(db, row.ref_id);
    return social != null && !isSocialOver(social, now);
  };
}
