import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { type CircleRow, type UserRow, listMembers, withTx } from "../db.js";
import { colorHex } from "../chat/chat-color.js";
import { HttpError } from "../lib/http.js";
import { isCalendarDate, isoDate, noticeDay } from "../lib/time.js";
import { parseId, readClock } from "../lib/validate.js";
import { notifyUsers } from "../push/notify.js";
import type { AppDeps } from "../app.js";
import {
  POLL_BAD_VOTE,
  POLL_CLOSED,
  POLL_ONLY_CREATOR,
  POLL_OPTION_COUNT,
  POLL_OPTION_DUPLICATE,
  POLL_OPTION_INVALID,
  POLL_OPTION_PAST,
  POLL_PUSH_FALLBACK_BODY,
  POLL_TITLE_TOO_LONG,
  POLL_WRONG_CIRCLE,
  pollPushTitle,
} from "./availability-poll-copy.js";

export const POLL_MIN_OPTIONS = 2;
export const POLL_MAX_OPTIONS = 6;
export const POLL_TITLE_MAX = 60;

type PollRow = { id: string; circle_id: string; creator_id: string; title: string; created_at: number; closed_at: number | null };
type OptionRow = { id: number; poll_id: string; for_date: string; at_time: string | null };
type VoteRow = { option_id: number; user_id: string; name: string; color: number | null; avatar_rev: string | null };
type PollInput = { title: string; options: Array<{ date: string; time: string | null }> };

/** A poll to create: an optional title and 2 to 6 distinct days (today or later), each with an optional time. Anything else is a 400. */
export function readPollInput(body: Record<string, unknown>, today: string): PollInput {
  const title = typeof body.title === "string" ? body.title.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim() : "";
  if (title.length > POLL_TITLE_MAX) throw new HttpError(400, POLL_TITLE_TOO_LONG);
  const raw = body.options;
  if (!Array.isArray(raw) || raw.length < POLL_MIN_OPTIONS || raw.length > POLL_MAX_OPTIONS) throw new HttpError(400, POLL_OPTION_COUNT);
  const seen = new Set<string>();
  const options = raw.map((item) => {
    const entry = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
    const date = entry.date;
    if (typeof date !== "string" || !isCalendarDate(date)) throw new HttpError(400, POLL_OPTION_INVALID);
    if (date < today) throw new HttpError(400, POLL_OPTION_PAST);
    const time = readClock(entry.time);
    const key = `${date}|${time ?? ""}`;
    if (seen.has(key)) throw new HttpError(400, POLL_OPTION_DUPLICATE);
    seen.add(key);
    return { date, time };
  });
  return { title, options };
}

function getPoll(db: DatabaseSync, id: string): PollRow | undefined {
  return db.prepare("SELECT * FROM availability_polls WHERE id = ?").get(id) as PollRow | undefined;
}

function isMember(db: DatabaseSync, circleId: string, userId: string): boolean {
  return Boolean(db.prepare("SELECT 1 FROM memberships WHERE circle_id = ? AND user_id = ?").get(circleId, userId));
}

function lastDate(db: DatabaseSync, pollId: string): string {
  const row = db.prepare("SELECT MAX(for_date) AS last FROM availability_poll_options WHERE poll_id = ?").get(pollId) as { last: string | null };
  return row.last ?? "";
}

/** Open means not closed and its last option day is today or later (APP_TZ). */
function isOpen(db: DatabaseSync, poll: PollRow, today: string): boolean {
  return poll.closed_at == null && lastDate(db, poll.id) >= today;
}

/** The poll for a member, else a 404 that does not say whether it exists. */
function requireMemberPoll(db: DatabaseSync, rawId: string, userId: string): PollRow {
  const poll = getPoll(db, parseId(rawId));
  if (!poll || !isMember(db, poll.circle_id, userId)) throw new HttpError(404, "not found");
  return poll;
}

function person(row: { id: string; name: string; color: number | null; avatar_rev: string | null }) {
  return { id: row.id, name: row.name, color: colorHex(row.id, row.color), avatarRev: row.avatar_rev || null };
}

function optionsOf(db: DatabaseSync, pollIds: string[]): OptionRow[] {
  return db.prepare(
    `SELECT id, poll_id, for_date, at_time FROM availability_poll_options
     WHERE poll_id IN (${pollIds.map(() => "?").join(", ")}) ORDER BY position ASC`,
  ).all(...pollIds) as unknown as OptionRow[];
}

function votesOf(db: DatabaseSync, optionIds: number[]): VoteRow[] {
  if (optionIds.length === 0) return [];
  return db.prepare(
    `SELECT v.option_id, v.user_id, u.name, u.color, u.avatar_rev FROM availability_poll_votes v JOIN users u ON u.id = v.user_id
     WHERE v.option_id IN (${optionIds.map(() => "?").join(", ")}) ORDER BY v.created_at ASC, u.name ASC`,
  ).all(...optionIds) as unknown as VoteRow[];
}

/** The payload shape of polls for one viewer: options with counts and voters, and whether the viewer made the poll. */
function pollsPayload(db: DatabaseSync, polls: PollRow[], viewerId: string, today: string) {
  if (polls.length === 0) return [];
  const options = optionsOf(db, polls.map((poll) => poll.id));
  const votes = votesOf(db, options.map((option) => option.id));
  return polls.map((poll) => ({
    id: poll.id,
    circleId: poll.circle_id,
    title: poll.title,
    createdAt: poll.created_at,
    creatorId: poll.creator_id,
    mine: poll.creator_id === viewerId,
    options: options.filter((option) => option.poll_id === poll.id).map((option) => {
      const voters = votes.filter((vote) => vote.option_id === option.id);
      return {
        id: option.id,
        date: option.for_date,
        time: option.at_time,
        whenLabel: noticeDay(option.for_date, today),
        count: voters.length,
        voters: voters.map((vote) => person({ id: vote.user_id, ...vote })),
        mine: voters.some((vote) => vote.user_id === viewerId),
      };
    }),
  }));
}

/** Open polls of the given circles, newest first, for a viewer who belongs to all of them. */
export function listOpenPolls(db: DatabaseSync, circleIds: string[], viewerId: string, today: string) {
  if (circleIds.length === 0) return [];
  const rows = db.prepare(
    `SELECT * FROM availability_polls WHERE circle_id IN (${circleIds.map(() => "?").join(", ")}) AND closed_at IS NULL
     AND (SELECT MAX(for_date) FROM availability_poll_options o WHERE o.poll_id = availability_polls.id) >= ?
     ORDER BY created_at DESC, id ASC`,
  ).all(...circleIds, today) as unknown as PollRow[];
  return pollsPayload(db, rows, viewerId, today);
}

/** Creates a poll in the circle and pushes the other members once. Returns the poll as the creator sees it. */
export async function createPoll(deps: AppDeps, user: UserRow, circle: CircleRow, body: Record<string, unknown>) {
  const now = deps.now();
  const today = isoDate(now, deps.config.tz);
  const input = readPollInput(body, today);
  const id = crypto.randomUUID();
  withTx(deps.db, () => {
    deps.db.prepare("INSERT INTO availability_polls (id, circle_id, creator_id, title, created_at) VALUES (?, ?, ?, ?, ?)")
      .run(id, circle.id, user.id, input.title, now);
    const insert = deps.db.prepare("INSERT INTO availability_poll_options (poll_id, for_date, at_time, position) VALUES (?, ?, ?, ?)");
    input.options.forEach((option, position) => insert.run(id, option.date, option.time, position));
  });
  const others = listMembers(deps.db, circle.id).filter((member) => member.id !== user.id);
  await notifyUsers(deps.db, deps.push, now, others.map((member) => ({
    userId: member.id,
    title: pollPushTitle(user.name),
    body: input.title || POLL_PUSH_FALLBACK_BODY,
    kind: "availability-poll",
    refId: id,
    tag: `availability-poll:${id}`,
    url: "/",
  })), circle);
  return pollsPayload(deps.db, [getPoll(deps.db, id)!], user.id, today)[0];
}

/** Reads {optionIds} and checks each belongs to the poll. */
function readOptionIds(db: DatabaseSync, pollId: string, raw: unknown): number[] {
  if (!Array.isArray(raw) || raw.some((value) => !Number.isInteger(value))) throw new HttpError(400, POLL_BAD_VOTE);
  const ids = [...new Set(raw as number[])];
  const own = new Set(optionsOf(db, [pollId]).map((option) => option.id));
  if (ids.some((id) => !own.has(id))) throw new HttpError(400, POLL_BAD_VOTE);
  return ids;
}

/** Replaces the member's votes on one open poll with the given options. An empty list clears them. */
export function votePoll(deps: AppDeps, user: UserRow, rawId: string, body: Record<string, unknown>) {
  const poll = requireMemberPoll(deps.db, rawId, user.id);
  const now = deps.now();
  const today = isoDate(now, deps.config.tz);
  if (!isOpen(deps.db, poll, today)) throw new HttpError(410, POLL_CLOSED);
  const ids = readOptionIds(deps.db, poll.id, body.optionIds);
  withTx(deps.db, () => {
    deps.db.prepare(
      "DELETE FROM availability_poll_votes WHERE user_id = ? AND option_id IN (SELECT id FROM availability_poll_options WHERE poll_id = ?)",
    ).run(user.id, poll.id);
    const insert = deps.db.prepare("INSERT INTO availability_poll_votes (option_id, user_id, created_at) VALUES (?, ?, ?)");
    for (const id of ids) insert.run(id, user.id, now);
  });
  return pollsPayload(deps.db, [poll], user.id, today)[0];
}

/**
 * Checks a pollId sent with a new plan: the caller made the poll, it is open and the plan is in its circle.
 * Returns the poll id to close with the plan, or null when no pollId was sent.
 */
export function checkPollForPlan(db: DatabaseSync, rawId: unknown, userId: string, circleId: string, today: string): string | null {
  if (rawId == null || rawId === "") return null;
  if (typeof rawId !== "string") throw new HttpError(400, POLL_BAD_VOTE);
  const poll = requireMemberPoll(db, rawId, userId);
  if (poll.creator_id !== userId) throw new HttpError(403, POLL_ONLY_CREATOR);
  if (!isOpen(db, poll, today)) throw new HttpError(410, POLL_CLOSED);
  if (poll.circle_id !== circleId) throw new HttpError(400, POLL_WRONG_CIRCLE);
  return poll.id;
}

/** Closes the poll for the plan made from it. Run in the same transaction as the plan insert. */
export function closePollForPlan(db: DatabaseSync, pollId: string, planId: string, now: number): void {
  const result = db.prepare("UPDATE availability_polls SET closed_at = ?, plan_id = ? WHERE id = ? AND closed_at IS NULL").run(now, planId, pollId);
  if (Number(result.changes) !== 1) throw new HttpError(410, POLL_CLOSED);
}
