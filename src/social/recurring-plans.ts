import {
  getCircleById,
  getPlan,
  listMembers,
  listPlanCircleIds,
  listRepeatingPlans,
  movePlanForward,
  retirePlanRecurrence,
  seriesDateTaken,
  setPlanRecurrence,
  withTx,
  type PlanRow,
  type UserRow,
} from "../db.js";
import { HttpError } from "../lib/http.js";
import { reopenEventChat } from "../chat/chat.js";
import { anchorRule, nextEndsAt, nextOccurrence, parseStoredRule, readRecurrence, type RepeatRule } from "../lib/recurrence.js";
import { addDays, daysBetween, isoDate } from "../lib/time.js";
import { notifyUsers } from "../push/notify.js";
import type { AppDeps } from "../app.js";
import { newPlanNotice } from "./plans.js";
import { visibleMembers } from "./visibility.js";

type Deps = Pick<AppDeps, "db" | "push" | "config" | "now">;

/** Done means ended by hand, past its end time, or (with no end time) on a day before today. */
export function isPlanDone(plan: PlanRow, today: string, now: number): boolean {
  if (plan.ended_at != null) return true;
  if (plan.ends_at != null) return plan.ends_at <= now;
  return (plan.ends_on ?? plan.for_date) < today;
}

type Slot = { date: string; endsAt: number | null; endsOn: string | null };

/**
 * The first later occurrence that is not past yet, with its end. Null when the rule is used up. A day an old
 * row of the same series already holds (the unique index) is skipped.
 */
function nextSlot(deps: Deps, plan: PlanRow, rule: RepeatRule, now: number, today: string): Slot | null {
  const span = plan.ends_on ? daysBetween(plan.for_date, plan.ends_on) : 0;
  let date = nextOccurrence(rule, plan.for_date);
  for (let step = 0; date && step < 400; step += 1, date = nextOccurrence(rule, date)) {
    const endsOn = span ? addDays(date, span) : null;
    if ((endsOn ?? date) < today) continue;
    if (plan.series_id && seriesDateTaken(deps.db, plan.series_id, plan.id, date)) continue;
    const endsAt = nextEndsAt(plan.ends_at, plan.for_date, date, plan.at_time, deps.config.tz);
    if (endsAt == null || endsAt > now) return { date, endsAt, endsOn };
  }
  return null;
}

/** One push per person for the next occurrence, host left out, the same text as a plan made by hand. */
async function pushNext(deps: Deps, plan: PlanRow, now: number, today: string): Promise<void> {
  const told = new Set<string>([plan.creator_id]);
  for (const circleId of listPlanCircleIds(deps.db, plan.id)) {
    const circle = getCircleById(deps.db, circleId);
    if (!circle) continue;
    const members = visibleMembers(deps.db, "plan", plan, listMembers(deps.db, circleId)).filter((member) => !told.has(member.id));
    for (const member of members) told.add(member.id);
    const notice = newPlanNotice(plan, plan.creator_name, today);
    await notifyUsers(deps.db, deps.push, now, members.map((member) => ({ userId: member.id, ...notice })), circle);
  }
}

/**
 * Handles one finished repeating plan: the same row moves to its next day, and its chat opens again.
 * A used-up rule, or a host who left the circle, ends the series quietly.
 */
async function rollOne(deps: Deps, plan: PlanRow, now: number, today: string): Promise<void> {
  const rule = parseStoredRule(plan.recurrence);
  const hostIn = listMembers(deps.db, plan.circle_id).some((member) => member.id === plan.creator_id);
  const slot = rule && hostIn ? nextSlot(deps, plan, rule, now, today) : null;
  if (!slot) {
    retirePlanRecurrence(deps.db, plan.id);
    return;
  }
  withTx(deps.db, () => {
    movePlanForward(deps.db, plan.id, slot.date, slot.endsOn, slot.endsAt, now);
    reopenEventChat(deps.db, plan.circle_id, "plan", plan.id);
  });
  const fresh = getPlan(deps.db, plan.id);
  if (fresh) await pushNext(deps, fresh, now, today);
}

/**
 * Reads the repeat rule from a plan edit. Host only. Validates now and returns the date the plan lands on
 * plus the write to run later, so a 400 or 403 happens before anything else is saved. A moved day
 * re-anchors the rule, and the date snaps forward to the rule's first day.
 */
export function readRecurrenceEdit(
  deps: Deps,
  user: UserRow,
  plan: PlanRow,
  body: Record<string, unknown>,
  forDate: string,
): { forDate: string; save: (() => void) | null } {
  const wanted = readRecurrence(body.recurrence, forDate);
  if (wanted !== undefined && user.id !== plan.creator_id) throw new HttpError(403, "Only the host can change how it repeats.");
  if (wanted === null) return { forDate, save: () => setPlanRecurrence(deps.db, plan.id, null) };
  const base = wanted ?? (forDate !== plan.for_date ? parseStoredRule(plan.recurrence) : null);
  if (!base) return { forDate, save: null };
  const anchored = anchorRule(base, forDate);
  if (plan.series_id && anchored.date !== plan.for_date && seriesDateTaken(deps.db, plan.series_id, plan.id, anchored.date)) {
    throw new HttpError(409, "This plan already repeats on that day.");
  }
  return { forDate: anchored.date, save: () => setPlanRecurrence(deps.db, plan.id, JSON.stringify(anchored.rule)) };
}

/**
 * Moves every repeating plan that is done to its next day, once. Safe to run again: a moved plan is no
 * longer done, so a rerun changes nothing and sends no second push. `onlyId` limits it to one plan.
 */
export async function materializeRecurringPlans(deps: Deps, onlyId?: string): Promise<void> {
  const now = deps.now();
  const today = isoDate(now, deps.config.tz);
  for (const plan of listRepeatingPlans(deps.db)) {
    if (onlyId && plan.id !== onlyId) continue;
    if (!isPlanDone(plan, today, now)) continue;
    try {
      await rollOne(deps, plan, now, today);
    } catch (error) {
      console.error("recurring plan failed", error instanceof Error ? error.name : "unknown");
    }
  }
}
