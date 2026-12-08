import type { DatabaseSync } from "node:sqlite";
import { HISTORY_DAYS } from "../db.js";
import { HttpError } from "../lib/http.js";
import { addDays, isoDate, zonedDateTime } from "../lib/time.js";

export type WrappedBuddy = { id: string; name: string; shared: number };

export type Wrapped = {
  year: number;
  eventsSince: string;
  plansJoined: number;
  plansHosted: number;
  freeNowPresses: number;
  messagesSent: number;
  topBuddies: WrappedBuddy[];
  busiestMonth: { month: number; count: number } | null;
  busiestWeekday: { weekday: number; count: number } | null;
  circles: number;
  circlesJoined: number;
};

/** The reply values that mean yes. Older rows say join or in. */
const YES = "reply IN ('coming', 'join', 'in') AND blocked = 0";

type Window = { userId: string; from: string; to: string; fromMs: number; toMs: number };

function count(db: DatabaseSync, sql: string, ...args: (string | number)[]): number {
  const row = db.prepare(sql).get(...args) as { n: number } | undefined;
  return row?.n ?? 0;
}

function plansJoined(db: DatabaseSync, w: Window): number {
  return count(
    db,
    `SELECT COUNT(*) AS n FROM plan_joins j JOIN plans p ON p.id = j.plan_id
     WHERE j.user_id = ? AND j.reply IN ('coming', 'join', 'in') AND j.blocked = 0 AND p.for_date BETWEEN ? AND ?`,
    w.userId,
    w.from,
    w.to,
  );
}

function plansHosted(db: DatabaseSync, w: Window): number {
  return count(db, "SELECT COUNT(*) AS n FROM plans WHERE creator_id = ? AND for_date BETWEEN ? AND ?", w.userId, w.from, w.to);
}

function pressesIn(db: DatabaseSync, w: Window): number {
  return count(db, "SELECT COUNT(*) AS n FROM socials WHERE creator_id = ? AND created_at BETWEEN ? AND ?", w.userId, w.fromMs, w.toMs);
}

/** Real messages in circle chats. Event chats are swept after 90 days, so they would undercount. */
function messagesIn(db: DatabaseSync, w: Window): number {
  return count(
    db,
    `SELECT COUNT(*) AS n FROM messages m JOIN chats c ON c.id = m.chat_id
     WHERE m.user_id = ? AND c.kind = 'circle' AND m.kind IN ('text', 'gif', 'photo')
       AND m.deleted_at IS NULL AND m.created_at BETWEEN ? AND ?`,
    w.userId,
    w.fromMs,
    w.toMs,
  );
}

type BuddyRow = { id: string; name: string; shared: number };

/** Others on the same events as the user (the host counts as being in), limited to people who share a circle with the user right now. */
function buddyRows(db: DatabaseSync, w: Window): BuddyRow[] {
  const plans = buddySql(
    `SELECT plan_id AS event_id, user_id FROM plan_joins WHERE ${YES} UNION SELECT id, creator_id FROM plans`,
    "plans p ON p.id = mine.event_id",
    "p.for_date",
  );
  const socials = buddySql(
    `SELECT social_id AS event_id, user_id FROM social_joins WHERE ${YES} UNION SELECT id, creator_id FROM socials`,
    "socials p ON p.id = mine.event_id",
    "COALESCE(p.starts_at, p.created_at)",
  );
  const total = new Map<string, number>();
  const add = (rows: unknown) => {
    for (const row of rows as { id: string; shared: number }[]) total.set(row.id, (total.get(row.id) ?? 0) + row.shared);
  };
  add(db.prepare(plans).all(w.userId, w.from, w.to));
  add(db.prepare(socials).all(w.userId, w.fromMs, w.toMs));
  const names = db.prepare("SELECT name FROM users WHERE id = ?");
  return [...total].map(([id, shared]) => ({ id, shared, name: (names.get(id) as { name: string }).name }));
}

/** Per person, how many of the user's events they were on too. ?1 user, ?2 and ?3 the window. */
function buddySql(members: string, eventJoin: string, when: string): string {
  return `WITH members AS (${members})
    SELECT o.user_id AS id, COUNT(*) AS shared FROM members mine
    JOIN members o ON o.event_id = mine.event_id JOIN ${eventJoin}
    WHERE mine.user_id = ?1 AND o.user_id <> ?1 AND ${when} BETWEEN ?2 AND ?3
      AND o.user_id IN (SELECT b.user_id FROM memberships a JOIN memberships b ON b.circle_id = a.circle_id WHERE a.user_id = ?1)
    GROUP BY o.user_id`;
}

function topBuddies(db: DatabaseSync, w: Window): WrappedBuddy[] {
  return buddyRows(db, w)
    .sort((a, b) => b.shared - a.shared || a.name.localeCompare(b.name))
    .slice(0, 3);
}

/** Every event the user joined or hosted, as the moment it happens: a plan's day, a social's start or press. */
function eventMoments(db: DatabaseSync, w: Window, tz: string): { month: number; weekday: number }[] {
  const planDays = db
    .prepare(
      `SELECT for_date AS day FROM plans WHERE for_date BETWEEN ?2 AND ?3 AND (creator_id = ?1 OR id IN
         (SELECT plan_id FROM plan_joins WHERE user_id = ?1 AND ${YES}))`,
    )
    .all(w.userId, w.from, w.to) as { day: string }[];
  const socialTimes = db
    .prepare(
      `SELECT COALESCE(starts_at, created_at) AS at FROM socials
       WHERE COALESCE(starts_at, created_at) BETWEEN ?2 AND ?3 AND (creator_id = ?1 OR id IN
         (SELECT social_id FROM social_joins WHERE user_id = ?1 AND ${YES}))`,
    )
    .all(w.userId, w.fromMs, w.toMs) as { at: number }[];
  return [...planDays.map((row) => row.day), ...socialTimes.map((row) => isoDate(row.at, tz))].map(dayParts);
}

function dayParts(iso: string): { month: number; weekday: number } {
  const [year, month, day] = iso.split("-").map(Number);
  return { month, weekday: new Date(Date.UTC(year, month - 1, day)).getUTCDay() };
}

/** The key with the highest count. A tie goes to the lowest key. Null when there is nothing. */
function busiest(keys: number[]): { key: number; count: number } | null {
  const tally = new Map<number, number>();
  for (const key of keys) tally.set(key, (tally.get(key) ?? 0) + 1);
  let best: { key: number; count: number } | null = null;
  for (const [key, n] of tally) {
    if (!best || n > best.count || (n === best.count && key < best.key)) best = { key, count: n };
  }
  return best;
}

function windowFor(userId: string, year: number, now: number, tz: string): Window & { eventsSince: string } {
  const jan1 = `${year}-01-01`;
  const dec31 = `${year}-12-31`;
  const floor = addDays(isoDate(now, tz), -HISTORY_DAYS);
  const eventsSince = jan1 > floor ? jan1 : floor;
  return {
    userId,
    from: eventsSince,
    to: dec31,
    fromMs: zonedDateTime(eventsSince, "00:00", tz),
    toMs: zonedDateTime(addDays(dec31, 1), "00:00", tz) - 1,
    eventsSince,
  };
}

/** The year asked for: a whole number from 2024 to this year. Missing means this year. Anything else is a 400. */
export function parseWrappedYear(raw: string | null, today: string): number {
  const current = Number(today.slice(0, 4));
  if (raw === null) return current;
  const year = /^\d{4}$/.test(raw) ? Number(raw) : NaN;
  if (!(year >= 2024 && year <= current)) throw new HttpError(400, "year must be 2024 to this year");
  return year;
}

/** One user's year in numbers. Only reads rows that belong to that user, or the people who share a circle with them. */
export function computeWrapped(db: DatabaseSync, userId: string, year: number, now: number, tz: string): Wrapped {
  const w = windowFor(userId, year, now, tz);
  const moments = eventMoments(db, w, tz);
  const month = busiest(moments.map((m) => m.month));
  const weekday = busiest(moments.map((m) => m.weekday));
  const yearStart = zonedDateTime(`${year}-01-01`, "00:00", tz);
  const yearEnd = zonedDateTime(`${year + 1}-01-01`, "00:00", tz) - 1;
  const calendar: Window = { ...w, fromMs: yearStart, toMs: yearEnd };
  return {
    year,
    eventsSince: w.eventsSince,
    plansJoined: plansJoined(db, w),
    plansHosted: plansHosted(db, w),
    freeNowPresses: pressesIn(db, w),
    messagesSent: messagesIn(db, calendar),
    topBuddies: topBuddies(db, w),
    busiestMonth: month && { month: month.key, count: month.count },
    busiestWeekday: weekday && { weekday: weekday.key, count: weekday.count },
    circles: count(db, "SELECT COUNT(*) AS n FROM memberships WHERE user_id = ?", userId),
    circlesJoined: count(db, "SELECT COUNT(*) AS n FROM memberships WHERE user_id = ? AND joined_at BETWEEN ? AND ?", userId, yearStart, yearEnd),
  };
}
