import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

/**
 * Sponti is not an account. A chat message that names @Sponti teaches the home taco a line for that
 * circle, and Sponti answers in the thread with a message of kind 'sponti' (stored under the asker's id).
 */
export const SPONTI_NAME = "Sponti";
/** Same as SPONTI.color in public/js/mentions.js. Taco orange, and AA on both black and white like the chat colors. */
export const SPONTI_COLOR = "#c0560a";

export const LINE_MIN = 3;
export const LINE_MAX = 80;
export const LINES_PER_DAY = 10;
export const LINES_PER_CIRCLE = 50;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Every line Sponti can say, by situation. Tests check a reply against its list, never one line. */
export const SPONTI_LINES = {
  learned: [
    "Sponti learned a new line 🌮",
    "*crunch crunch* Sponti swallowed that line whole. Delicious.",
    "Line tucked into the shell, right next to the guac.",
    "Sponti wrote it on a napkin and folded it into a tortilla.",
    "Ooh, a fresh line. Sponti is practicing it in the mirror.",
    "Line stashed between the salsa and the lime. Sponti will use it.",
    "*happy taco wiggle* Sponti will say that when you least expect it.",
    "Sponti nibbled the line like a warm chip. Crunchy, and kept.",
  ],
  hint: [
    "Teach me a line! Try: @Sponti you are the salsa to my chips",
    "Sponti is listening. Write a funny line after my name and I will say it on Now.",
    "*taco tilts head* Say @Sponti and then the line, 3 to 80 characters.",
    "Feed me a line, like @Sponti taco tuesday is a lifestyle",
  ],
  size: [
    "That line is too long or too short for Sponti. Try 3 to 80 characters.",
    "Sponti cannot chew that one, too long or too short. Keep it to a snack.",
    "*taco squints* Too long or too short. One short line, no links.",
  ],
  full: [
    "Sponti is full. Too many lines today, try again tomorrow.",
    "Burp. Sponti cannot fit another line today. Come back tomorrow.",
    "*pats tiny belly* Sponti has had enough lines for today.",
  ],
} as const;

export type SpontiKind = keyof typeof SPONTI_LINES;

/** The last line given for each kind, so the same line is not handed out twice in a row. */
const lastGiven: Partial<Record<SpontiKind, string>> = {};

/** One line of the list, at random, never the same one as last time when the list has a choice. */
export function spontiLine(kind: SpontiKind): string {
  const lines: readonly string[] = SPONTI_LINES[kind];
  const last = lastGiven[kind];
  const pool = lines.length > 1 && last !== undefined ? lines.filter((line) => line !== last) : lines;
  const line = pool[crypto.randomInt(pool.length)];
  lastGiven[kind] = line;
  return line;
}

/** The trimmed line when it is one line, 3 to 80 characters and has no link, else null. */
export function cleanSpontiLine(raw: string): string | null {
  const text = raw.trim();
  if (text.length < LINE_MIN || text.length > LINE_MAX) return null;
  if (/[\r\n]/.test(text) || /https?:\/\/|www\./i.test(text)) return null;
  return text;
}

/** Saves the line for the circle and returns what Sponti says back. Keeps 50 per circle, oldest dropped first. */
export function teachLine(
  db: DatabaseSync,
  taught: { userId: string; circleId: string | null; rest: string; now: number },
): string {
  const text = cleanSpontiLine(taught.rest);
  if (!taught.rest.trim()) return spontiLine("hint");
  if (!text || !taught.circleId) return spontiLine("size");
  const today = db.prepare("SELECT COUNT(*) AS n FROM sponti_lines WHERE user_id = ? AND created_at > ?").get(taught.userId, taught.now - DAY_MS) as { n: number | bigint };
  if (Number(today.n) >= LINES_PER_DAY) return spontiLine("full");
  db.prepare("INSERT INTO sponti_lines (id, circle_id, user_id, text, created_at) VALUES (?, ?, ?, ?, ?)").run(crypto.randomUUID(), taught.circleId, taught.userId, text, taught.now);
  db.prepare(
    `DELETE FROM sponti_lines WHERE circle_id = ? AND id NOT IN
       (SELECT id FROM sponti_lines WHERE circle_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?)`,
  ).run(taught.circleId, taught.circleId, LINES_PER_CIRCLE);
  return spontiLine("learned");
}

/** The circle's lines, newest first, for the Now bubble. Only this circle's, never another's. */
export function circleLines(db: DatabaseSync, circleId: string, userId: string) {
  const rows = db.prepare(
    `SELECT l.id, l.text, l.user_id, u.name FROM sponti_lines l JOIN users u ON u.id = l.user_id
     WHERE l.circle_id = ? ORDER BY l.created_at DESC, l.rowid DESC`,
  ).all(circleId) as Array<{ id: string; text: string; user_id: string; name: string }>;
  return rows.map((row) => ({ id: row.id, text: row.text, author: row.name.trim().split(/\s+/)[0], mine: row.user_id === userId }));
}

/** Removes the line when the user wrote it and is still in its circle. False when there is no such line. */
export function removeLine(db: DatabaseSync, userId: string, lineId: string): boolean {
  const result = db.prepare(
    `DELETE FROM sponti_lines WHERE id = ? AND user_id = ?
       AND circle_id IN (SELECT circle_id FROM memberships WHERE user_id = ?)`,
  ).run(lineId, userId, userId);
  return Number(result.changes) > 0;
}
