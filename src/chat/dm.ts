import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { MemberRow } from "../db.js";
import { colorHex } from "./chat-color.js";
import { isPersonKind, plainText, unreadCount, type ChatRow } from "./chat.js";

/** The ref_id of a direct-message chat: both user ids, sorted, so a pair has exactly one thread. */
export function dmKey(a: string, b: string): string {
  return [a, b].sort().join(":");
}

/** The other person in a direct-message chat. */
export function dmOther(refId: string, userId: string): string {
  return refId.split(":").find((id) => id !== userId) ?? "";
}

/** A circle both people are in right now, or null when they share none. */
export function sharedCircle(db: DatabaseSync, a: string, b: string): string | null {
  const row = db.prepare(
    `SELECT m1.circle_id AS circle_id FROM memberships m1
     JOIN memberships m2 ON m2.circle_id = m1.circle_id AND m2.user_id = ?
     WHERE m1.user_id = ? ORDER BY m1.circle_id LIMIT 1`,
  ).get(b, a) as { circle_id: string } | undefined;
  return row?.circle_id ?? null;
}

/** The one dm chat for a pair, whatever circle it was made in. */
export function findDm(db: DatabaseSync, key: string): ChatRow | undefined {
  const row = db.prepare("SELECT * FROM chats WHERE kind = 'dm' AND ref_id = ?").get(key);
  return row ? ({ ...row } as ChatRow) : undefined;
}

/** Makes the pair's chat under a circle they share now. chats.circle_id needs one; nothing reads dms by it. */
export function createDm(db: DatabaseSync, key: string, circleId: string, now: number): ChatRow {
  db.prepare(
    "INSERT INTO chats (id, circle_id, kind, ref_id, title, created_at, last_push_at) VALUES (?, ?, 'dm', ?, '', ?, 0)",
  ).run(crypto.randomUUID(), circleId, key, now);
  return findDm(db, key)!;
}

/** Both people in a dm, as the audience of its chat. */
export function dmMembers(db: DatabaseSync, refId: string): MemberRow[] {
  const [a, b] = refId.split(":");
  return db.prepare(
    "SELECT id, name, color, avatar_rev, 0 AS joined_at, 0 AS is_admin FROM users WHERE id IN (?, ?) ORDER BY name",
  ).all(a, b).map((row) => ({ ...row }) as MemberRow);
}

type Conversation = {
  userId: string;
  name: string;
  color: string;
  avatarRev: number | null;
  preview: string;
  previewBy: string;
  lastAt: number;
  unread: number;
};

/** Everyone this person has a dm with and at least one message in, newest first, with the total unread. */
export function dmInbox(db: DatabaseSync, userId: string): { conversations: Conversation[]; unread: number } {
  const chats = db.prepare("SELECT id, ref_id FROM chats WHERE kind = 'dm' AND instr(ref_id, ?) > 0").all(userId) as Array<{ id: string; ref_id: string }>;
  const conversations: Conversation[] = [];
  for (const chat of chats) {
    if (!chat.ref_id.split(":").includes(userId)) continue;
    const last = db.prepare(
      `SELECT m.body, m.kind, m.created_at, m.user_id, u.name FROM messages m JOIN users u ON u.id = m.user_id
       WHERE m.chat_id = ? AND m.deleted_at IS NULL AND m.kind != 'taco' ORDER BY m.created_at DESC, m.rowid DESC LIMIT 1`,
    ).get(chat.id) as { body: string; kind: string; created_at: number; user_id: string; name: string } | undefined;
    const other = db.prepare("SELECT id, name, color, avatar_rev FROM users WHERE id = ?").get(dmOther(chat.ref_id, userId)) as
      | { id: string; name: string; color: number | null; avatar_rev: number | null }
      | undefined;
    if (!last || !other) continue;
    conversations.push({
      userId: other.id,
      name: other.name,
      color: colorHex(other.id, other.color),
      avatarRev: other.avatar_rev || null,
      preview: (isPersonKind(last.kind) ? plainText(last.kind, last.body) : last.body).slice(0, 80),
      previewBy: last.name,
      lastAt: last.created_at,
      unread: unreadCount(db, chat.id, userId),
    });
  }
  conversations.sort((a, b) => b.lastAt - a.lastAt);
  return { conversations, unread: conversations.reduce((sum, row) => sum + row.unread, 0) };
}
