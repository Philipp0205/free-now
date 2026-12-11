import type { DatabaseSync } from "node:sqlite";
import {
  EXPIRING_SOON_DAYS,
  HOST_BONUS_CAP,
  HOST_BONUS_PER_GUEST,
  HOST_POINTS,
  JOIN_POINTS,
  LEVELS,
  WINDOW_DAYS,
} from "./taco-rules.js";
import { postTacoNotices, type LevelChange, type NewTacoRow } from "./taco-notices.js";

export { LEVELS };

const DAY = 24 * 60 * 60 * 1000;

export type TacoStatus = {
  points: number;
  level: number;
  name: string;
  next: { name: string; at: number } | null;
  pointsToNext: number;
  progress: number;
};

/** Level, name, next step and 0..1 progress within the current level for a point total. */
export function tacoStatus(points: number): TacoStatus {
  const total = Math.max(0, Math.floor(points));
  let level = 0;
  while (level + 1 < LEVELS.length && total >= LEVELS[level + 1].at) level += 1;
  const current = LEVELS[level];
  const next = LEVELS[level + 1] ?? null;
  if (!next) return { points: total, level, name: current.name, next: null, pointsToNext: 0, progress: 1 };
  return {
    points: total,
    level,
    name: current.name,
    next: { name: next.name, at: next.at },
    pointsToNext: next.at - total,
    progress: (total - current.at) / (next.at - current.at),
  };
}

const YES = "('coming', 'join', 'in')";

export type Source = { kind: "plan" | "social"; table: string; joins: string; fk: string; happened: string; at: string };

export const SOURCES: Source[] = [
  { kind: "plan", table: "plans", joins: "plan_joins", fk: "plan_id", happened: "(e.for_date <= ? OR e.ended_at IS NOT NULL)", at: "COALESCE(e.ended_at, unixepoch(e.for_date) * 1000)" },
  { kind: "social", table: "socials", joins: "social_joins", fk: "social_id", happened: "COALESCE(e.starts_at, e.created_at) <= ?", at: "COALESCE(e.starts_at, e.created_at)" },
];

/** SQL for when event `e` happened, never later than the ? it is given (now). */
export function eventTimeSql(source: Source): string {
  return `MIN(?, ${source.at})`;
}

/** SQL for the points the host of event `e` earns: the base plus a capped bonus per other guest who is in. */
export function hostPointsSql(source: Source): string {
  const guests = `(SELECT COUNT(*) FROM ${source.joins} g WHERE g.${source.fk} = e.id AND g.reply IN ${YES} AND g.blocked = 0 AND g.user_id <> e.creator_id)`;
  return `(${HOST_POINTS} + MIN(${HOST_BONUS_CAP}, ${HOST_BONUS_PER_GUEST} * ${guests}))`;
}

function insertSql(source: Source, role: "join" | "host", scoped: boolean): string {
  const who = role === "join" ? "j.user_id" : "e.creator_id";
  const from =
    role === "join"
      ? `${source.joins} j JOIN ${source.table} e ON e.id = j.${source.fk}`
      : `${source.table} e`;
  const rule = role === "join" ? `AND j.reply IN ${YES} AND j.blocked = 0 AND j.user_id <> e.creator_id` : "";
  const points = role === "join" ? String(JOIN_POINTS) : hostPointsSql(source);
  return `INSERT OR IGNORE INTO taco_points (user_id, kind, event_id, role, earned_at, points)
    SELECT ${who}, '${source.kind}', e.id, '${role}', ${eventTimeSql(source)}, ${points}
    FROM ${from}
    WHERE ${source.happened} ${rule} ${scoped ? `AND ${who} = ?` : ""}
      AND NOT EXISTS (
        SELECT 1 FROM taco_points t
        WHERE t.user_id = ${who} AND t.kind = '${source.kind}' AND t.event_id = e.id AND t.role = '${role}')
    RETURNING user_id, kind, event_id, role, points, earned_at`;
}

/** Windowed points of one person at `now`. */
function windowTotal(db: DatabaseSync, userId: string, now: number): number {
  const row = db.prepare("SELECT COALESCE(SUM(points), 0) AS total FROM taco_points WHERE user_id = ? AND earned_at > ?").get(userId, now - WINDOW_DAYS * DAY) as { total: number };
  return Number(row.total);
}

/** Each person's level before and after the rows just inserted, counting only points inside the window. */
function levelChanges(db: DatabaseSync, rows: NewTacoRow[], now: number): Map<string, LevelChange> {
  const added = new Map<string, number>();
  for (const row of rows) if (row.earned_at > now - WINDOW_DAYS * DAY) added.set(row.user_id, (added.get(row.user_id) ?? 0) + row.points);
  const changes = new Map<string, LevelChange>();
  for (const userId of new Set(rows.map((row) => row.user_id))) {
    const total = windowTotal(db, userId, now);
    changes.set(userId, { before: tacoStatus(total - (added.get(userId) ?? 0)).level, after: tacoStatus(total).level });
  }
  return changes;
}

/**
 * Records points for every happened event someone joined or hosted that is not recorded yet, stamped with when
 * the event happened. Idempotent, so it is also the backfill. Pass userId to scan only that person. Run it before
 * sweep() drops old events. An event deleted before it happened earns nothing. New rows post quiet circle chat lines.
 */
export function awardTacoPoints(db: DatabaseSync, now: number, today: string, userId?: string): void {
  const fresh: NewTacoRow[] = [];
  for (const source of SOURCES) {
    const cutoff = source.kind === "plan" ? today : now;
    for (const role of ["join", "host"] as const) {
      const args = userId === undefined ? [now, cutoff] : [now, cutoff, userId];
      fresh.push(...(db.prepare(insertSql(source, role, userId !== undefined)).all(...args) as NewTacoRow[]));
    }
  }
  if (fresh.length) postTacoNotices(db, fresh, levelChanges(db, fresh, now), now);
}

export type TacoMe = TacoStatus & {
  expiringSoon: number;
  windowDays: number;
  rules: {
    levels: Array<{ level: number; name: string; at: number }>;
    join: number;
    host: number;
    hostBonusPerGuest: number;
    hostBonusCap: number;
    windowDays: number;
  };
};

/** The numbers the client shows in the "how levels work" sheet. */
function tacoRules(): TacoMe["rules"] {
  return {
    levels: LEVELS.map((level, i) => ({ level: i, name: level.name, at: level.at })),
    join: JOIN_POINTS,
    host: HOST_POINTS,
    hostBonusPerGuest: HOST_BONUS_PER_GUEST,
    hostBonusCap: HOST_BONUS_CAP,
    windowDays: WINDOW_DAYS,
  };
}

/** Taco status of one person from points earned in the last WINDOW_DAYS days, plus what falls out soon. */
export function tacoFor(db: DatabaseSync, userId: string, now: number): TacoMe {
  const from = now - WINDOW_DAYS * DAY;
  const soon = now - (WINDOW_DAYS - EXPIRING_SOON_DAYS) * DAY;
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(points), 0) AS total,
              COALESCE(SUM(CASE WHEN earned_at <= ? THEN points ELSE 0 END), 0) AS soon
       FROM taco_points WHERE user_id = ? AND earned_at > ?`,
    )
    .get(soon, userId, from) as { total: number; soon: number };
  return { ...tacoStatus(Number(row.total)), expiringSoon: Number(row.soon), windowDays: WINDOW_DAYS, rules: tacoRules() };
}

/** Taco level for each of the given people from their last WINDOW_DAYS days, in one query. People with no recent points are 0. */
export function tacoLevelsFor(db: DatabaseSync, userIds: string[], now: number): Map<string, number> {
  const levels = new Map<string, number>(userIds.map((id) => [id, 0]));
  if (userIds.length === 0) return levels;
  const rows = db
    .prepare(
      `SELECT user_id AS id, SUM(points) AS total
       FROM taco_points WHERE earned_at > ? AND user_id IN (${userIds.map(() => "?").join(", ")}) GROUP BY user_id`,
    )
    .all(now - WINDOW_DAYS * DAY, ...userIds) as Array<{ id: string; total: number }>;
  for (const row of rows) levels.set(row.id, tacoStatus(Number(row.total)).level);
  return levels;
}

/** Taco level and name for every member of a circle, in one query. Members with no recent points are missing. */
export function tacoLevelsForCircle(db: DatabaseSync, circleId: string, now: number): Map<string, { level: number; name: string }> {
  const rows = db
    .prepare(
      `SELECT t.user_id AS id, SUM(t.points) AS total
       FROM taco_points t JOIN memberships m ON m.user_id = t.user_id
       WHERE m.circle_id = ? AND t.earned_at > ? GROUP BY t.user_id`,
    )
    .all(circleId, now - WINDOW_DAYS * DAY) as Array<{ id: string; total: number }>;
  const levels = new Map<string, { level: number; name: string }>();
  for (const row of rows) {
    const status = tacoStatus(Number(row.total));
    levels.set(row.id, { level: status.level, name: status.name });
  }
  return levels;
}
