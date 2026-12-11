import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { type PlanRow, getCircleById, getPlan, listPlanJoins } from "../db.js";
import { isoDate, zonedDateTime } from "../lib/time.js";
import { notifyUsers } from "../push/notify.js";
import type { PushSender } from "../app-kit/web-push.ts";
import { canViewEventPhoto } from "./event-photo-access.js";
import { MOMENT_PUSH_BODY, MOMENT_PUSH_TITLE } from "./moment-copy.js";
import { isPlanCancelled, isPlanOver, isPlanOverOn } from "./over.js";

/** How long a plan with a start time but no end time is treated as lasting. */
export const DEFAULT_MOMENT_WINDOW_MS = 2 * 60 * 60 * 1000;
const MINUTE_MS = 60_000;
const IN_REPLIES = new Set(["coming", "join", "in"]);

type WindowPlan = Pick<PlanRow, "for_date" | "at_time" | "ends_at">;
export type MomentWindow = { start: number; end: number };

/** [start, end) in which the moment may fall. Null for a plan without a start time. */
export function momentWindow(plan: WindowPlan, tz: string): MomentWindow | null {
  if (!plan.at_time) return null;
  const start = zonedDateTime(plan.for_date, plan.at_time, tz);
  const end = plan.ends_at != null && plan.ends_at > start ? plan.ends_at : start + DEFAULT_MOMENT_WINDOW_MS;
  return { start, end };
}

/** A whole-minute instant, uniform over the window, never before its start and never at or after its end. */
export function pickMomentAt(window: MomentWindow, random: () => number = Math.random): number {
  const first = Math.ceil(window.start / MINUTE_MS);
  const last = Math.ceil(window.end / MINUTE_MS) - 1;
  if (last < first) return window.start;
  const index = Math.min(Math.floor(random() * (last - first + 1)), last - first);
  return (first + Math.max(index, 0)) * MINUTE_MS;
}

export type MomentState = "none" | "pending" | "open" | "done" | "missed";

/** Where the moment stands. A moment that was never reached before the plan ended is "none", not "missed". */
export function momentState(input: { momentAt: number | null; photos: number; over: boolean; now: number; endedAt: number | null }): MomentState {
  if (input.photos > 0) return "done";
  if (input.momentAt == null) return "none";
  if (input.over) return input.momentAt <= (input.endedAt ?? input.now) ? "missed" : "none";
  return input.momentAt <= input.now ? "open" : "pending";
}

type MomentRow = { moment_at: number; notified_at: number | null };

function getMomentRow(db: DatabaseSync, planId: string): MomentRow | undefined {
  return db.prepare("SELECT moment_at, notified_at FROM plan_moments WHERE plan_id = ?").get(planId) as MomentRow | undefined;
}

/** Creator plus everyone whose reply is yes. Blocked people are not in listPlanJoins. */
export function momentAttendeeIds(db: DatabaseSync, plan: PlanRow): string[] {
  const ids = new Set([plan.creator_id]);
  for (const join of listPlanJoins(db, plan.id)) if (IN_REPLIES.has(join.reply)) ids.add(join.id);
  return [...ids];
}

export type MomentPhoto = { id: string; userId: string; userName: string; createdAt: number };

/** Photos oldest first. */
export function listMomentPhotos(db: DatabaseSync, planId: string): MomentPhoto[] {
  const rows = db
    .prepare(
      `SELECT p.id, p.user_id, u.name, p.created_at FROM plan_moment_photos p JOIN users u ON u.id = p.user_id
       WHERE p.plan_id = ? ORDER BY p.created_at ASC, p.rowid ASC`,
    )
    .all(planId) as Array<{ id: string; user_id: string; name: string; created_at: number }>;
  return rows.map((row) => ({ id: row.id, userId: row.user_id, userName: row.name, createdAt: row.created_at }));
}

/** The state for a plan right now, from its stored moment and photos. */
export function planMomentState(db: DatabaseSync, plan: PlanRow, now: number, over: boolean): MomentState {
  const photos = db.prepare("SELECT COUNT(*) AS n FROM plan_moment_photos WHERE plan_id = ?").get(plan.id) as { n: number };
  return momentState({ momentAt: getMomentRow(db, plan.id)?.moment_at ?? null, photos: photos.n, over, now, endedAt: plan.ended_at });
}

/**
 * The plan payload's `moment` field. Attendees get every state and canSnap true. Other people who can see the plan
 * get only the result (done or missed) with canSnap false, so nothing hints at a coming moment.
 */
export function momentField(db: DatabaseSync, plan: PlanRow, viewerId: string | null, today: string, now: number) {
  if (!viewerId || !canViewEventPhoto(db, "plan", plan, viewerId)) return {};
  const canSnap = momentAttendeeIds(db, plan).includes(viewerId);
  const state = planMomentState(db, plan, now, isPlanOverOn(plan, now, today));
  if (!canSnap && state !== "done" && state !== "missed") return {};
  return { moment: { state, photos: listMomentPhotos(db, plan.id), canSnap } };
}

/** Records a photo row and returns its id. Call before writing the file, so a sweep never sees a file without a row. */
export function addMomentPhoto(db: DatabaseSync, planId: string, userId: string, now: number): string {
  const id = crypto.randomUUID();
  db.prepare("INSERT INTO plan_moment_photos (id, plan_id, user_id, created_at) VALUES (?, ?, ?, ?)").run(id, planId, userId, now);
  return id;
}

export function removeMomentPhoto(db: DatabaseSync, id: string): void {
  db.prepare("DELETE FROM plan_moment_photos WHERE id = ?").run(id);
}

export function liveMomentPhotoIds(db: DatabaseSync): Set<string> {
  const rows = db.prepare("SELECT id FROM plan_moment_photos").all() as Array<{ id: string }>;
  return new Set(rows.map((row) => row.id));
}

const inWindow = (at: number, window: MomentWindow) => at >= window.start && at < window.end;

/** Plans that are on today and whose moment may still come: picks one moment each, once. Safe to run every minute. */
export function scheduleMoments(db: DatabaseSync, now: number, tz: string, random: () => number = Math.random): void {
  const today = isoDate(now, tz);
  const ids = db
    .prepare("SELECT id FROM plans WHERE at_time IS NOT NULL AND ended_at IS NULL AND for_date <= ? AND COALESCE(ends_on, for_date) >= ?")
    .all(today, today) as Array<{ id: string }>;
  for (const { id } of ids) {
    const plan = getPlan(db, id);
    const window = plan && momentWindow(plan, tz);
    if (!plan || !window || window.end <= now || isPlanOver(plan, now, tz) || isPlanCancelled(plan, tz)) continue;
    scheduleOne(db, plan.id, window, now, random);
  }
}

function scheduleOne(db: DatabaseSync, planId: string, window: MomentWindow, now: number, random: () => number): void {
  // A moment is never picked in the past: a plan that is already under way gets one from now on.
  const from = Math.min(Math.max(window.start, now), window.end - 1);
  const pick = () => pickMomentAt({ start: from, end: window.end }, random);
  db.prepare("INSERT OR IGNORE INTO plan_moments (plan_id, moment_at, notified_at) VALUES (?, ?, NULL)").run(planId, pick());
  const row = getMomentRow(db, planId);
  if (!row || row.notified_at != null || inWindow(row.moment_at, window)) return;
  db.prepare("UPDATE plan_moments SET moment_at = ? WHERE plan_id = ? AND notified_at IS NULL").run(pick(), planId);
}

/** Claims the row. True only for the caller that got it, so a moment is pushed once. */
function claimMoment(db: DatabaseSync, planId: string, now: number): boolean {
  const result = db.prepare("UPDATE plan_moments SET notified_at = ? WHERE plan_id = ? AND notified_at IS NULL").run(now, planId);
  return Number(result.changes) === 1;
}

/** Pushes every attendee once when a moment falls due. Returns how many plans were pushed. */
export async function sendDueMoments(db: DatabaseSync, push: PushSender, now: number, tz: string): Promise<number> {
  const due = db.prepare("SELECT plan_id, moment_at FROM plan_moments WHERE moment_at <= ? AND notified_at IS NULL").all(now) as Array<{ plan_id: string; moment_at: number }>;
  let sent = 0;
  for (const row of due) {
    const plan = getPlan(db, row.plan_id);
    if (!plan) continue;
    const ended = isPlanOver(plan, now, tz) || isPlanCancelled(plan, tz);
    const window = momentWindow(plan, tz);
    // A moment outside the edited window waits for scheduleMoments to re-pick it.
    if (!ended && !(window && inWindow(row.moment_at, window))) continue;
    if (!claimMoment(db, plan.id, now) || ended || listMomentPhotos(db, plan.id).length) continue;
    await pushMoment(db, push, plan, now);
    sent += 1;
  }
  return sent;
}

async function pushMoment(db: DatabaseSync, push: PushSender, plan: PlanRow, now: number): Promise<void> {
  const circle = { id: plan.circle_id, name: getCircleById(db, plan.circle_id)?.name ?? "" };
  const notices = momentAttendeeIds(db, plan).map((userId) => ({
    userId,
    title: MOMENT_PUSH_TITLE,
    body: MOMENT_PUSH_BODY,
    url: `/?plan=${plan.id}&moment=1`,
    kind: "plan-moment",
    refId: plan.id,
    tag: `plan-moment:${plan.id}`,
  }));
  await notifyUsers(db, push, now, notices, circle);
}
