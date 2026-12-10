import type { DatabaseSync } from "node:sqlite";

// Points per happened event: joining it, and hosting it on top.
const JOIN_POINTS = 1;
const HOST_POINTS = 1;

/** Taco levels. `at` is the total points needed. Level 0 is the empty shell. */
export const LEVELS = [
  { name: "Empty shell", at: 0 },
  { name: "Meat", at: 3 },
  { name: "Lettuce", at: 8 },
  { name: "Cheese", at: 15 },
  { name: "Tomato", at: 25 },
  { name: "Salsa", at: 40 },
  { name: "Fully loaded", at: 60 },
] as const;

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

type Source = { kind: "plan" | "social"; table: string; joins: string; fk: string; happened: string };

const SOURCES: Source[] = [
  { kind: "plan", table: "plans", joins: "plan_joins", fk: "plan_id", happened: "(e.for_date <= ? OR e.ended_at IS NOT NULL)" },
  { kind: "social", table: "socials", joins: "social_joins", fk: "social_id", happened: "COALESCE(e.starts_at, e.created_at) <= ?" },
];

function insertSql(source: Source, role: "join" | "host", scoped: boolean): string {
  const who = role === "join" ? "j.user_id" : "e.creator_id";
  const from =
    role === "join"
      ? `${source.joins} j JOIN ${source.table} e ON e.id = j.${source.fk}`
      : `${source.table} e`;
  const rule = role === "join" ? `AND j.reply IN ${YES} AND j.blocked = 0` : "";
  return `INSERT OR IGNORE INTO taco_points (user_id, kind, event_id, role, earned_at)
    SELECT ${who}, '${source.kind}', e.id, '${role}', ?
    FROM ${from}
    WHERE ${source.happened} ${rule} ${scoped ? `AND ${who} = ?` : ""}
      AND NOT EXISTS (
        SELECT 1 FROM taco_points t
        WHERE t.user_id = ${who} AND t.kind = '${source.kind}' AND t.event_id = e.id AND t.role = '${role}')`;
}

/**
 * Records a point for every happened event someone joined or hosted that is not recorded yet. Idempotent, so it
 * is also the backfill. Pass userId to scan only that person. Run it before sweep() drops old events.
 */
export function awardTacoPoints(db: DatabaseSync, now: number, today: string, userId?: string): void {
  for (const source of SOURCES) {
    const cutoff = source.kind === "plan" ? today : now;
    for (const role of ["join", "host"] as const) {
      const args = userId === undefined ? [now, cutoff] : [now, cutoff, userId];
      db.prepare(insertSql(source, role, userId !== undefined)).run(...args);
    }
  }
}

/** Taco status of one person from their recorded points. */
export function tacoFor(db: DatabaseSync, userId: string): TacoStatus {
  const row = db
    .prepare("SELECT COALESCE(SUM(CASE role WHEN 'host' THEN ? ELSE ? END), 0) AS total FROM taco_points WHERE user_id = ?")
    .get(HOST_POINTS, JOIN_POINTS, userId) as { total: number };
  return tacoStatus(Number(row.total));
}

/** Taco level for each of the given people, in one query. People with no points are 0. */
export function tacoLevelsFor(db: DatabaseSync, userIds: string[]): Map<string, number> {
  const levels = new Map<string, number>(userIds.map((id) => [id, 0]));
  if (userIds.length === 0) return levels;
  const rows = db
    .prepare(
      `SELECT user_id AS id, SUM(CASE role WHEN 'host' THEN ? ELSE ? END) AS total
       FROM taco_points WHERE user_id IN (${userIds.map(() => "?").join(", ")}) GROUP BY user_id`,
    )
    .all(HOST_POINTS, JOIN_POINTS, ...userIds) as Array<{ id: string; total: number }>;
  for (const row of rows) levels.set(row.id, tacoStatus(Number(row.total)).level);
  return levels;
}

/** Taco level and name for every member of a circle, in one query. Members with no points are missing. */
export function tacoLevelsForCircle(db: DatabaseSync, circleId: string): Map<string, { level: number; name: string }> {
  const rows = db
    .prepare(
      `SELECT t.user_id AS id, SUM(CASE t.role WHEN 'host' THEN ? ELSE ? END) AS total
       FROM taco_points t JOIN memberships m ON m.user_id = t.user_id
       WHERE m.circle_id = ? GROUP BY t.user_id`,
    )
    .all(HOST_POINTS, JOIN_POINTS, circleId) as Array<{ id: string; total: number }>;
  const levels = new Map<string, { level: number; name: string }>();
  for (const row of rows) {
    const status = tacoStatus(Number(row.total));
    levels.set(row.id, { level: status.level, name: status.name });
  }
  return levels;
}
