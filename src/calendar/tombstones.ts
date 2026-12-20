import type { DatabaseSync } from "node:sqlite";
import type { PlanRow } from "../db.js";

/** A cancelled event stays in the feed this long, so slow calendar apps (Google: 12 to 24 hours) still see it. */
export const TOMBSTONE_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;

export type FeedEventRow = {
  user_id: string;
  plan_id: string;
  summary: string;
  for_date: string;
  at_time: string | null;
  ends_at: number | null;
  ends_on: string | null;
  sequence: number;
  last_modified: number;
  cancelled_at: number | null;
};

/**
 * Remembers each plan the feed showed a person. When one stops showing (deleted,
 * declined, removed, circle left or unlinked) it becomes a cancelled row with the
 * same plan id and a higher SEQUENCE. Returns the SEQUENCE to emit per listed plan.
 */
export function recordListed(db: DatabaseSync, userId: string, plans: PlanRow[]): Map<string, number> {
  const get = db.prepare("SELECT sequence, cancelled_at, last_modified FROM calendar_feed_events WHERE user_id = ? AND plan_id = ?");
  const put = db.prepare(
    `INSERT INTO calendar_feed_events (user_id, plan_id, summary, for_date, at_time, ends_at, ends_on, sequence, last_modified, cancelled_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
     ON CONFLICT(user_id, plan_id) DO UPDATE SET summary = excluded.summary, for_date = excluded.for_date,
       at_time = excluded.at_time, ends_at = excluded.ends_at, ends_on = excluded.ends_on, sequence = excluded.sequence,
       last_modified = excluded.last_modified, cancelled_at = NULL`,
  );
  const out = new Map<string, number>();
  for (const plan of plans) {
    const old = get.get(userId, plan.id) as { sequence: number; cancelled_at: number | null; last_modified: number } | undefined;
    const own = plan.updated_at == null ? 0 : Math.max(1, Math.ceil((plan.updated_at - plan.created_at) / 1000));
    // Both restoration and later edits must beat any feed-specific revision.
    const changed = old && (old.cancelled_at != null || old.last_modified !== (plan.updated_at ?? plan.created_at));
    const seq = Math.max(own, old ? old.sequence + (changed ? 1 : 0) : 0);
    put.run(userId, plan.id, plan.note, plan.for_date, plan.at_time ?? null, plan.ends_at ?? null, plan.ends_on ?? null, seq, plan.updated_at ?? plan.created_at);
    out.set(plan.id, seq);
  }
  return out;
}

/** Marks one remembered event cancelled and bumps SEQUENCE. A second call changes nothing. */
export function writeTombstone(db: DatabaseSync, userId: string, planId: string, now: number): boolean {
  const result = db
    .prepare("UPDATE calendar_feed_events SET sequence = sequence + 1, cancelled_at = ? WHERE user_id = ? AND plan_id = ? AND cancelled_at IS NULL")
    .run(now, userId, planId);
  return Number(result.changes) > 0;
}

/**
 * Cancels remembered events that are no longer listed, drops ones that only aged out
 * of the window, expires old tombstones, and returns the live tombstones to emit.
 * `capped` means the feed hit its event limit, so an unlisted plan may just not fit.
 */
export function syncTombstones(
  db: DatabaseSync,
  userId: string,
  listedIds: Set<string>,
  opts: { now: number; fromDate: string; capped: boolean },
): FeedEventRow[] {
  const rows = db.prepare("SELECT * FROM calendar_feed_events WHERE user_id = ?").all(userId) as FeedEventRow[];
  for (const row of rows) {
    if (row.cancelled_at != null || listedIds.has(row.plan_id) || opts.capped) continue;
    if (row.for_date < opts.fromDate) db.prepare("DELETE FROM calendar_feed_events WHERE user_id = ? AND plan_id = ?").run(userId, row.plan_id);
    else writeTombstone(db, userId, row.plan_id, opts.now);
  }
  db.prepare("DELETE FROM calendar_feed_events WHERE user_id = ? AND cancelled_at IS NOT NULL AND cancelled_at < ?").run(userId, opts.now - TOMBSTONE_DAYS * DAY_MS);
  return db.prepare("SELECT * FROM calendar_feed_events WHERE user_id = ? AND cancelled_at IS NOT NULL").all(userId) as FeedEventRow[];
}
