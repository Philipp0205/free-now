import type { AppDeps } from "../app.js";
import { listPlansOverSince, listSocialsExpiredSince, type PlanRow, type SocialRow } from "../db.js";
import { addDays, endOfDay, isoDate } from "../lib/time.js";
import { planPayload, socialPayload } from "./payload.js";
import { isPlanCancelled, isSocialCancelled } from "./over.js";
import { visibleEvents } from "./visibility.js";

/** How long an ended event stays on home. */
export const RECENT_MS = 48 * 3_600_000;

/** When a plan ended: the host's end, else its end time, else midnight after its last day. */
export function planEndTime(plan: PlanRow, tz: string): number {
  return plan.ended_at ?? plan.ends_at ?? endOfDay(plan.ends_on ?? plan.for_date, tz) + 1;
}

/** Plans of these circles that ended in the last 48h, newest end first. Cancelled ones are left out. */
export function recentlyEndedPlans(deps: AppDeps, circleIds: string[], viewerId: string) {
  const now = deps.now();
  const tz = deps.config.tz;
  const today = isoDate(now, tz);
  const seen = new Map<string, PlanRow>();
  for (const id of circleIds) {
    const rows = listPlansOverSince(deps.db, id, addDays(today, -3), today, now);
    for (const row of visibleEvents(deps.db, "plan", rows, viewerId)) seen.set(row.id, row);
  }
  return [...seen.values()]
    .filter((row) => !isPlanCancelled(row, tz) && planEndTime(row, tz) > now - RECENT_MS && planEndTime(row, tz) <= now)
    .sort((a, b) => planEndTime(b, tz) - planEndTime(a, tz))
    .map((row) => ({ ...planPayload(deps.db, row, today, viewerId, now), endTime: planEndTime(row, tz) }));
}

/** Socials of these circles that expired in the last 48h, newest end first. Cancelled ones are left out. */
export function recentlyEndedSocials(deps: AppDeps, circleIds: string[], viewerId: string) {
  const now = deps.now();
  const seen = new Map<string, SocialRow>();
  for (const id of circleIds) {
    for (const row of visibleEvents(deps.db, "social", listSocialsExpiredSince(deps.db, id, now - RECENT_MS, now), viewerId)) seen.set(row.id, row);
  }
  return [...seen.values()]
    .filter((row) => !isSocialCancelled(row, now))
    .sort((a, b) => b.expires_at - a.expires_at)
    .map((row) => ({ ...socialPayload(deps.db, row, viewerId, now), endTime: row.expires_at }));
}
