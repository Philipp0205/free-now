import crypto from "node:crypto";
import { all, one, type ChatDeps } from "./chat.js";
import { billTotal, moneyText, readBillBody } from "./bill.js";
import { readPollBody } from "./poll.js";

type Deps = Pick<ChatDeps, "db" | "now">;

/** Queued messages older than this are dropped at claim time instead of sent late. */
export const WA_STALE_MS = 3_600_000;
export const WA_LEASE_MS = 60_000;
export const WA_MAX_ATTEMPTS = 5;
const BACKOFF_MS = 15_000;

type MessageRow = { id: string; chat_id: string; user_id: string; body: string; kind: string; created_at: number; deleted_at: number | null; name: string };

function messageWithAuthor(db: Deps["db"], messageId: string): MessageRow | undefined {
  return one<MessageRow>(
    db,
    "SELECT m.id, m.chat_id, m.user_id, m.body, m.kind, m.created_at, m.deleted_at, u.name FROM messages m JOIN users u ON u.id = m.user_id WHERE m.id = ?",
    messageId,
  );
}

/** True when this author approved the link and the message was written at or after that decision. */
function hasConsent(db: Deps["db"], linkId: string, message: { user_id: string; created_at: number }): boolean {
  const row = one<{ status: string; decided_at: number }>(db, "SELECT status, decided_at FROM wa_consents WHERE link_id = ? AND user_id = ?", linkId, message.user_id);
  return row?.status === "approved" && message.created_at >= row.decided_at;
}

/** The WhatsApp text for a message, or null for kinds that are not sent. */
function waText(message: MessageRow): string | null {
  const who = `*${message.name}:*`;
  if (message.kind === "text" || message.kind === "system") return `${who} ${message.body}`;
  if (message.kind === "gif") return `${who} sent a GIF`;
  if (message.kind === "poll") {
    const poll = readPollBody(message.body);
    return poll ? `${who} Poll: ${poll.question} (${poll.options.join(", ")})` : null;
  }
  if (message.kind === "bill") {
    const bill = readBillBody(message.body);
    // A bill has no title of its own, so its line items name it.
    return bill ? `${who} Split bill: ${bill.items.map((item) => item.name).join(", ")} (${moneyText(billTotal(bill), bill.currency)})` : null;
  }
  return null;
}

/**
 * Queues one new message for WhatsApp when its chat is an event chat with an active link and its
 * author approved that link before writing it. Never backfills, and never queues bot lines or photos.
 */
export function enqueueWhatsApp(deps: Deps, messageId: string): void {
  const message = messageWithAuthor(deps.db, messageId);
  if (!message || message.deleted_at != null || waText(message) === null) return;
  const link = one<{ id: string }>(
    deps.db,
    `SELECT l.id FROM wa_links l JOIN chats c ON c.id = l.chat_id
     WHERE l.chat_id = ? AND l.status = 'active' AND c.kind IN ('social', 'plan')`,
    message.chat_id,
  );
  if (!link || !hasConsent(deps.db, link.id, message)) return;
  const now = deps.now();
  deps.db
    .prepare("INSERT INTO wa_outbox (id, message_id, link_id, status, attempts, next_attempt_at, created_at, updated_at) VALUES (?, ?, ?, 'pending', 0, ?, ?, ?)")
    .run(crypto.randomUUID(), message.id, link.id, now, now, now);
}

type OutboxRow = { id: string; message_id: string; link_id: string; created_at: number };
export type WaJob = { id: string; linkId: string; messageId: string; waGroupId: string; text: string; createdAt: number };

function skip(deps: Deps, id: string, error: string): void {
  deps.db.prepare("UPDATE wa_outbox SET status = 'skipped', error = ?, updated_at = ? WHERE id = ?").run(error, deps.now(), id);
}

/** Re-checks age, link and consent right before handing a row out. Skips it and returns null if any fails. */
function validJob(deps: Deps, row: OutboxRow): WaJob | null {
  if (deps.now() - row.created_at > WA_STALE_MS) return skip(deps, row.id, "expired"), null;
  const link = one<{ status: string; wa_group_id: string }>(deps.db, "SELECT status, wa_group_id FROM wa_links WHERE id = ?", row.link_id);
  if (!link || link.status !== "active") return skip(deps, row.id, "link_stopped"), null;
  const message = messageWithAuthor(deps.db, row.message_id);
  const text = message && message.deleted_at == null ? waText(message) : null;
  if (!message || text === null || !hasConsent(deps.db, row.link_id, message)) return skip(deps, row.id, "no_consent"), null;
  return { id: row.id, linkId: row.link_id, messageId: row.message_id, waGroupId: link.wa_group_id, text, createdAt: row.created_at };
}

/** Hands the bridge up to `limit` due jobs and leases each one for a minute. */
export function claimWhatsApp(deps: Deps, limit: number): WaJob[] {
  const now = deps.now();
  const rows = all<OutboxRow>(
    deps.db,
    "SELECT id, message_id, link_id, created_at FROM wa_outbox WHERE status = 'pending' AND next_attempt_at <= ? ORDER BY created_at ASC, rowid ASC LIMIT ?",
    now,
    limit,
  );
  const jobs: WaJob[] = [];
  for (const row of rows) {
    const job = validJob(deps, row);
    if (!job) continue;
    deps.db.prepare("UPDATE wa_outbox SET attempts = attempts + 1, next_attempt_at = ?, updated_at = ? WHERE id = ?").run(now + WA_LEASE_MS, now, row.id);
    jobs.push(job);
  }
  return jobs;
}

/** Records the bridge's result for a job. False when the id is unknown. */
export function ackWhatsApp(deps: Deps, input: { id: string; ok: boolean; waMessageId: string | null; error: string | null }): boolean {
  const row = one<{ attempts: number }>(deps.db, "SELECT attempts FROM wa_outbox WHERE id = ?", input.id);
  if (!row) return false;
  const now = deps.now();
  if (input.ok) {
    deps.db.prepare("UPDATE wa_outbox SET status = 'sent', wa_message_id = ?, error = NULL, updated_at = ? WHERE id = ?").run(input.waMessageId, now, input.id);
  } else if (row.attempts >= WA_MAX_ATTEMPTS) {
    deps.db.prepare("UPDATE wa_outbox SET status = 'failed', error = ?, updated_at = ? WHERE id = ?").run(input.error, now, input.id);
  } else {
    const next = now + BACKOFF_MS * 2 ** Math.max(0, row.attempts - 1);
    deps.db.prepare("UPDATE wa_outbox SET status = 'pending', next_attempt_at = ?, error = ?, updated_at = ? WHERE id = ?").run(next, input.error, now, input.id);
  }
  return true;
}
