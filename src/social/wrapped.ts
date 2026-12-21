import type { DatabaseSync } from "node:sqlite";
import { HISTORY_DAYS } from "../db.js";
import { HttpError } from "../lib/http.js";
import { addDays, isoDate, zonedDateTime } from "../lib/time.js";

export type WrappedBuddy = { id: string; name: string; shared: number };

export type WrappedWinner = { id: string; name: string; count: number; isMe: boolean };
export type WrappedCircleAward = {
  circleId: string;
  circleName: string;
  activity: number;
  topHost: WrappedWinner | null;
  topJoiner: WrappedWinner | null;
};

export type Wrapped = {
  year: number;
  eventsSince: string;
  plansJoined: number;
  plansHosted: number;
  freeNowPresses: number;
  messagesSent: number;
  topBuddies: WrappedBuddy[];
  circleAwards: WrappedCircleAward[];
  busiestMonth: { month: number; count: number } | null;
  busiestWeekday: { weekday: number; count: number } | null;
  favouriteCategory: { category: string; count: number } | null;
  circles: number;
  circlesJoined: number;
};

/** The reply values that mean yes. Older rows say join or in. */
const YES = "reply IN ('coming', 'join', 'in') AND blocked = 0";

type Window = { userId: string; from: string; to: string; fromMs: number; toMs: number };

/** An event must be in a current circle and visible to the viewer. */
function eventScope(kind: "plan" | "social", alias: string): string {
  const circle = kind === "plan"
    ? `EXISTS (SELECT 1 FROM plan_circles pc JOIN memberships m ON m.circle_id = pc.circle_id WHERE pc.plan_id = ${alias}.id AND m.user_id = ?1)`
    : `EXISTS (SELECT 1 FROM memberships m WHERE m.circle_id = ${alias}.circle_id AND m.user_id = ?1)`;
  return `${circle} AND (NOT EXISTS (SELECT 1 FROM event_invitees i WHERE i.kind = '${kind}' AND i.event_id = ${alias}.id)
    OR ${alias}.creator_id = ?1 OR EXISTS (SELECT 1 FROM event_invitees i WHERE i.kind = '${kind}' AND i.event_id = ${alias}.id AND i.user_id = ?1))`;
}

function count(db: DatabaseSync, sql: string, ...args: (string | number)[]): number {
  const row = db.prepare(sql).get(...args) as { n: number } | undefined;
  return row?.n ?? 0;
}

function plansJoined(db: DatabaseSync, w: Window): number {
  return count(
    db,
    `SELECT COUNT(*) AS n FROM plan_joins j JOIN plans p ON p.id = j.plan_id
     WHERE j.user_id = ?1 AND j.reply IN ('coming', 'join', 'in') AND j.blocked = 0 AND p.for_date BETWEEN ?2 AND ?3 AND ${eventScope("plan", "p")}`,
    w.userId,
    w.from,
    w.to,
  );
}

function plansHosted(db: DatabaseSync, w: Window): number {
  return count(db, `SELECT COUNT(*) AS n FROM plans p WHERE p.creator_id = ?1 AND p.for_date BETWEEN ?2 AND ?3 AND ${eventScope("plan", "p")}`, w.userId, w.from, w.to);
}

function pressesIn(db: DatabaseSync, w: Window): number {
  return count(db, `SELECT COUNT(*) AS n FROM socials p WHERE p.creator_id = ?1 AND p.created_at BETWEEN ?2 AND ?3 AND ${eventScope("social", "p")}`, w.userId, w.fromMs, w.toMs);
}

/** Real messages in circle chats. Event chats are swept after 90 days, so they would undercount. */
function messagesIn(db: DatabaseSync, w: Window): number {
  return count(
    db,
    `SELECT COUNT(*) AS n FROM messages m JOIN chats c ON c.id = m.chat_id
     WHERE m.user_id = ?1 AND c.kind = 'circle' AND m.kind IN ('text', 'gif', 'photo')
       AND m.deleted_at IS NULL AND m.created_at BETWEEN ?2 AND ?3
       AND EXISTS (SELECT 1 FROM memberships member WHERE member.circle_id = c.circle_id AND member.user_id = ?1)`,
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
    "plan",
  );
  const socials = buddySql(
    `SELECT social_id AS event_id, user_id FROM social_joins WHERE ${YES} UNION SELECT id, creator_id FROM socials`,
    "socials p ON p.id = mine.event_id",
    "COALESCE(p.starts_at, p.created_at)",
    "social",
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
function buddySql(members: string, eventJoin: string, when: string, kind: "plan" | "social"): string {
  return `WITH members AS (${members})
    SELECT o.user_id AS id, COUNT(*) AS shared FROM members mine
    JOIN members o ON o.event_id = mine.event_id JOIN ${eventJoin}
    WHERE mine.user_id = ?1 AND o.user_id <> ?1 AND ${when} BETWEEN ?2 AND ?3 AND ${eventScope(kind, "p")}
      AND o.user_id IN (SELECT b.user_id FROM memberships a JOIN memberships b ON b.circle_id = a.circle_id WHERE a.user_id = ?1)
    GROUP BY o.user_id`;
}

type Awardee = { circleId: string; id: string; name: string; at: number };

/** Current members of the viewer's circles, one row per person and plan, oldest first. ?1 viewer, ?2 and ?3 the window. */
function awardRows(db: DatabaseSync, people: string, w: Window): Awardee[] {
  return db
    .prepare(
      `WITH people AS (${people})
       SELECT pc.circle_id AS circleId, u.id AS id, u.name AS name, MIN(x.at) AS at
       FROM plan_circles pc
       JOIN plans p ON p.id = pc.plan_id
       JOIN people x ON x.plan_id = p.id
       JOIN memberships mine ON mine.circle_id = pc.circle_id AND mine.user_id = ?1
       JOIN memberships m ON m.circle_id = pc.circle_id AND m.user_id = x.user_id
       JOIN users u ON u.id = x.user_id
       WHERE p.for_date BETWEEN ?2 AND ?3 AND ${eventScope("plan", "p")}
       GROUP BY pc.circle_id, p.id, u.id
       ORDER BY at`,
    )
    .all(w.userId, w.from, w.to) as Awardee[];
}

type Winner = WrappedWinner;

/** Per circle, the person with the most rows. A tie goes to who got there first, then name, then id. */
function winners(rows: Awardee[], me: string): Map<string, Winner> {
  const tally = new Map<string, Map<string, { name: string; count: number; at: number }>>();
  for (const row of rows) {
    const circle = tally.get(row.circleId) ?? new Map();
    const entry = circle.get(row.id) ?? { name: row.name, count: 0, at: 0 };
    circle.set(row.id, { name: row.name, count: entry.count + 1, at: row.at });
    tally.set(row.circleId, circle);
  }
  const best = new Map<string, Winner>();
  for (const [circleId, people] of tally) {
    const ranked = [...people].sort(
      ([idA, a], [idB, b]) =>
        b.count - a.count || a.at - b.at || a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || idA.localeCompare(idB),
    );
    const [id, top] = ranked[0];
    best.set(circleId, { id, name: top.name, count: top.count, isMe: id === me });
  }
  return best;
}

/** The three busiest circles of the viewer, with who hosted and who joined the most there. */
function circleAwards(db: DatabaseSync, w: Window): WrappedCircleAward[] {
  const hosts = winners(awardRows(db, "SELECT id AS plan_id, creator_id AS user_id, created_at AS at FROM plans", w), w.userId);
  const joiners = winners(
    awardRows(
      db,
      `SELECT plan_id, user_id, joined_at AS at FROM plan_joins WHERE ${YES}
       UNION ALL SELECT id, creator_id, created_at FROM plans`,
      w,
    ),
    w.userId,
  );
  const busy = db
    .prepare(
      `SELECT c.id AS circleId, c.name AS circleName, COUNT(DISTINCT p.id) AS activity
       FROM memberships mine
       JOIN circles c ON c.id = mine.circle_id
       JOIN plan_circles pc ON pc.circle_id = c.id
       JOIN plans p ON p.id = pc.plan_id
       WHERE mine.user_id = ?1 AND p.for_date BETWEEN ?2 AND ?3 AND ${eventScope("plan", "p")}
       GROUP BY c.id`,
    )
    .all(w.userId, w.from, w.to) as { circleId: string; circleName: string; activity: number }[];
  return busy
    .map((row) => ({ ...row, topHost: hosts.get(row.circleId) ?? null, topJoiner: joiners.get(row.circleId) ?? null }))
    .filter((row) => row.topHost || row.topJoiner)
    .sort((a, b) => b.activity - a.activity || a.circleName.localeCompare(b.circleName))
    .slice(0, 3);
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
      `SELECT p.for_date AS day FROM plans p WHERE p.for_date BETWEEN ?2 AND ?3 AND (p.creator_id = ?1 OR p.id IN
         (SELECT plan_id FROM plan_joins WHERE user_id = ?1 AND ${YES})) AND ${eventScope("plan", "p")}`,
    )
    .all(w.userId, w.from, w.to) as { day: string }[];
  const socialTimes = db
    .prepare(
      `SELECT COALESCE(p.starts_at, p.created_at) AS at FROM socials p
       WHERE COALESCE(p.starts_at, p.created_at) BETWEEN ?2 AND ?3 AND (p.creator_id = ?1 OR p.id IN
         (SELECT social_id FROM social_joins WHERE user_id = ?1 AND ${YES})) AND ${eventScope("social", "p")}`,
    )
    .all(w.userId, w.fromMs, w.toMs) as { at: number }[];
  return [...planDays.map((row) => row.day), ...socialTimes.map((row) => isoDate(row.at, tz))].map(dayParts);
}

/** The most frequent explicit category of a visible plan the viewer attended. */
function favouriteCategory(db: DatabaseSync, w: Window): Wrapped["favouriteCategory"] {
  return (db.prepare(
    `SELECT p.category AS category, COUNT(*) AS count FROM plans p
     WHERE p.for_date BETWEEN ?2 AND ?3 AND p.category IS NOT NULL AND p.category <> 'other'
       AND (p.creator_id = ?1 OR p.id IN (SELECT plan_id FROM plan_joins WHERE user_id = ?1 AND ${YES}))
       AND ${eventScope("plan", "p")}
     GROUP BY p.category ORDER BY count DESC, p.category ASC LIMIT 1`,
  ).get(w.userId, w.from, w.to) as Wrapped["favouriteCategory"] | undefined) ?? null;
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
  const today = isoDate(now, tz);
  const dec31 = `${year}-12-31` < today ? `${year}-12-31` : today;
  const floor = addDays(today, -HISTORY_DAYS);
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
    circleAwards: circleAwards(db, w),
    busiestMonth: month && { month: month.key, count: month.count },
    busiestWeekday: weekday && { weekday: weekday.key, count: weekday.count },
    favouriteCategory: favouriteCategory(db, w),
    circles: count(db, "SELECT COUNT(*) AS n FROM memberships WHERE user_id = ?", userId),
    circlesJoined: count(db, "SELECT COUNT(*) AS n FROM memberships WHERE user_id = ? AND joined_at BETWEEN ? AND ?", userId, yearStart, yearEnd),
  };
}
