import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { normalizeEmail } from "../app-kit/auth-code.ts";
import type { Mailer } from "../app-kit/mailer.ts";
import { HttpError } from "../lib/http.js";
import { feedTokenHash, feedUrls, newFeedToken } from "./calendar.js";

type Share = { id: string; email: string; createdAt: number };

/** Lists only the owner's recipients, never their tokens. */
export function listCalendarShares(db: DatabaseSync, userId: string): Share[] {
  return db.prepare("SELECT id, email, created_at AS createdAt FROM calendar_feed_shares WHERE user_id = ? ORDER BY created_at DESC, rowid DESC").all(userId) as Share[];
}

/** Sends a fresh, independent link, removing it if mail delivery fails. */
export async function shareCalendar(db: DatabaseSync, mailer: Mailer | undefined, userId: string, rawEmail: unknown, origin: string, now: number): Promise<Share[]> {
  const email = typeof rawEmail === "string" ? normalizeEmail(rawEmail) : null;
  if (!email) throw new HttpError(400, "Enter a valid email address.");
  if (!mailer) throw new HttpError(503, "Email is unavailable. Try again later.");
  if (db.prepare("SELECT 1 FROM calendar_feed_shares WHERE user_id = ? AND email = ?").get(userId, email)) {
    throw new HttpError(409, "Already shared with this email address.");
  }
  const id = crypto.randomUUID();
  const token = newFeedToken();
  db.prepare("INSERT INTO calendar_feed_shares (id, user_id, email, token_hash, created_at) VALUES (?, ?, ?, ?, ?)").run(id, userId, email, feedTokenHash(token), now);
  const { url } = feedUrls(origin, token);
  const text = `Someone shared their Spontaco calendar with you.\n\nPaste this private link into your calendar app's subscription settings:\n${url}\n\nAnyone with this link can see their plans. Keep it private.`;
  try {
    await mailer.send({ to: email, subject: "A Spontaco calendar was shared with you", text, html: `<p>Someone shared their Spontaco calendar with you.</p><p>Paste this private link into your calendar app's subscription settings:</p><p><a href="${url}">${url}</a></p><p>Anyone with this link can see their plans. Keep it private.</p>` });
  } catch {
    db.prepare("DELETE FROM calendar_feed_shares WHERE id = ? AND user_id = ?").run(id, userId);
    console.error("calendar share email failed");
    throw new HttpError(503, "Could not send email. Try again later.");
  }
  return listCalendarShares(db, userId);
}

/** Revokes one owner's share immediately. */
export function revokeCalendarShare(db: DatabaseSync, userId: string, id: string): boolean {
  return Number(db.prepare("DELETE FROM calendar_feed_shares WHERE user_id = ? AND id = ?").run(userId, id).changes) > 0;
}
