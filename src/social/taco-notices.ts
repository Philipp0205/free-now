import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { LEVELS } from "./taco-rules.js";

const DAY = 24 * 60 * 60 * 1000;
/** Points older than this never get a chat line, so a catch-up or backfill cannot flood the chat. */
export const NOTICE_MAX_AGE_MS = 2 * DAY;

/** A taco_points row that awardTacoPoints just inserted. */
export type NewTacoRow = {
  user_id: string;
  kind: "plan" | "social";
  event_id: string;
  role: "join" | "host";
  points: number;
  earned_at: number;
};

/** Someone's windowed level before and after the new rows. */
export type LevelChange = { before: number; after: number };

export type TacoLine = { text: string; type: "points" | "level"; level: number; name: string; points: number };

/** The stored message body of a taco line: its words plus what the client needs to draw it. */
export function tacoBody(line: TacoLine): string {
  return JSON.stringify(line);
}

/** The words and meta of a stored taco body, or null when it is not one. */
export function readTacoBody(body: string): TacoLine | null {
  try {
    const line = JSON.parse(body) as TacoLine;
    return typeof line?.text === "string" && (line.type === "points" || line.type === "level") ? line : null;
  } catch {
    return null;
  }
}

function pointsText(name: string, row: NewTacoRow, title: string): string {
  if (row.role === "host") return `${name} +${row.points} for hosting${title ? ` ${title}` : ""}`;
  return `${name} +${row.points} for ${title || "joining"}`;
}

function eventInfo(db: DatabaseSync, row: NewTacoRow): { title: string; circles: string[] } | null {
  const table = row.kind === "plan" ? "plans" : "socials";
  const event = db.prepare(`SELECT note, circle_id FROM ${table} WHERE id = ?`).get(row.event_id) as { note: string | null; circle_id: string } | undefined;
  if (!event) return null;
  const circles = new Set([event.circle_id]);
  if (row.kind === "plan") {
    const linked = db.prepare("SELECT circle_id FROM plan_circles WHERE plan_id = ?").all(row.event_id) as Array<{ circle_id: string }>;
    for (const link of linked) circles.add(link.circle_id);
  }
  return { title: (event.note ?? "").trim(), circles: [...circles] };
}

function circleChatId(db: DatabaseSync, circleId: string, now: number): string {
  db.prepare(
    `INSERT INTO chats (id, circle_id, kind, ref_id, host_id, title, created_at, last_push_at)
     VALUES (?, ?, 'circle', '', NULL, 'Circle chat', ?, 0)
     ON CONFLICT(circle_id, kind, ref_id) DO NOTHING`,
  ).run(crypto.randomUUID(), circleId, now);
  return (db.prepare("SELECT id FROM chats WHERE circle_id = ? AND kind = 'circle' AND ref_id = ''").get(circleId) as { id: string }).id;
}

function insertLine(db: DatabaseSync, circleId: string, userId: string, line: TacoLine, now: number): string {
  const id = crypto.randomUUID();
  db.prepare("INSERT INTO messages (id, chat_id, user_id, body, kind, created_at) VALUES (?, ?, ?, ?, 'taco', ?)").run(
    id,
    circleChatId(db, circleId, now),
    userId,
    tacoBody(line),
    now,
  );
  return id;
}

/** One points line per person per event per circle: a second pass updates the line it already made. */
function putPointsLine(db: DatabaseSync, circleId: string, row: NewTacoRow, line: TacoLine, now: number): void {
  const key = [circleId, row.user_id, row.kind, row.event_id];
  const known = db.prepare("SELECT message_id FROM taco_notices WHERE circle_id = ? AND user_id = ? AND kind = ? AND event_id = ?").get(...key) as { message_id: string } | undefined;
  if (known) {
    const done = db.prepare("UPDATE messages SET body = ? WHERE id = ? AND deleted_at IS NULL").run(tacoBody(line), known.message_id);
    if (Number(done.changes) > 0) return;
  }
  const id = insertLine(db, circleId, row.user_id, line, now);
  db.prepare("INSERT OR REPLACE INTO taco_notices (circle_id, user_id, kind, event_id, message_id) VALUES (?, ?, ?, ?, ?)").run(...key, id);
}

/**
 * Posts "Kruno +3 for hosting Taco night" into every circle of the event the person is in, and, when their level
 * went up in this pass, "Amanda reached level 4 · Tomato" into those same circles. Silent: no push, no unread.
 */
export function postTacoNotices(db: DatabaseSync, rows: NewTacoRow[], levels: Map<string, LevelChange>, now: number): void {
  const reached = new Map<string, Set<string>>();
  for (const row of rows) {
    if (row.points <= 0 || row.earned_at < now - NOTICE_MAX_AGE_MS) continue;
    const info = eventInfo(db, row);
    const user = db.prepare("SELECT name FROM users WHERE id = ?").get(row.user_id) as { name: string } | undefined;
    if (!info || !user) continue;
    const level = levels.get(row.user_id)?.after ?? 0;
    const line: TacoLine = { text: pointsText(user.name, row, info.title), type: "points", level, name: LEVELS[level].name, points: row.points };
    for (const circleId of info.circles) {
      if (!db.prepare("SELECT 1 FROM memberships WHERE user_id = ? AND circle_id = ?").get(row.user_id, circleId)) continue;
      putPointsLine(db, circleId, row, line, now);
      if (!reached.has(row.user_id)) reached.set(row.user_id, new Set());
      reached.get(row.user_id)!.add(circleId);
    }
  }
  for (const [userId, circles] of reached) postLevelLines(db, userId, circles, levels.get(userId), now);
}

function postLevelLines(db: DatabaseSync, userId: string, circles: Set<string>, change: LevelChange | undefined, now: number): void {
  if (!change || change.after <= change.before) return;
  const user = db.prepare("SELECT name FROM users WHERE id = ?").get(userId) as { name: string };
  const name = LEVELS[change.after].name;
  const line: TacoLine = { text: `${user.name} reached level ${change.after} · ${name}`, type: "level", level: change.after, name, points: 0 };
  for (const circleId of circles) insertLine(db, circleId, userId, line, now);
}
