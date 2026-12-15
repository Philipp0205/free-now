import crypto from "node:crypto";
import { clearChatNotifications } from "../db.js";
import { notifyUsers } from "../push/notify.js";
import { colorHex } from "./chat-color.js";
import {
  accessThread,
  all,
  ChatError,
  chatAudience,
  cleanText,
  one,
  plainText,
  replyTarget,
  threadPayload,
  type Access,
  type ChatDeps,
} from "./chat.js";
import { topicCreateRecipients, topicReplyRecipients } from "./topic-notify.js";
import type { DatabaseSync } from "node:sqlite";

const TITLE_MAX = 80;
const PREVIEW_MAX = 80;
const FACES_MAX = 3;
const CARDS_MAX = 50;
const PUSH_BODY_MAX = 140;

type TopicRow = { id: string; circle_id: string; title: string; starter_id: string; created_at: number; last_activity: number };

/** A circle's topics as cards for one viewer, most recently active first. */
export function topicCards(db: DatabaseSync, circleId: string, userId: string) {
  const topics = all<TopicRow>(db, "SELECT * FROM topics WHERE circle_id = ? ORDER BY last_activity DESC, rowid DESC LIMIT ?", circleId, CARDS_MAX);
  return topics.map((topic) => topicCard(db, topic, userId));
}

function topicCard(db: DatabaseSync, topic: TopicRow, userId: string) {
  const live = "topic_id = ? AND deleted_at IS NULL";
  const count = Number(one<{ n: number }>(db, `SELECT COUNT(*) AS n FROM messages WHERE ${live}`, topic.id)?.n ?? 0);
  const faces = all<{ id: string; name: string; color: number | null; avatar_rev: number | null }>(
    db,
    `SELECT u.id, u.name, u.color, u.avatar_rev FROM messages m JOIN users u ON u.id = m.user_id
     WHERE m.topic_id = ? AND m.deleted_at IS NULL GROUP BY u.id ORDER BY MIN(m.rowid) ASC LIMIT ?`,
    topic.id,
    FACES_MAX,
  );
  const last = count > 1
    ? one<{ body: string; kind: string; name: string }>(
      db,
      `SELECT m.body, m.kind, u.name FROM messages m JOIN users u ON u.id = m.user_id
       WHERE m.topic_id = ? AND m.deleted_at IS NULL ORDER BY m.created_at DESC, m.rowid DESC LIMIT 1`,
      topic.id,
    )
    : undefined;
  const unread = Number(one<{ n: number }>(
    db,
    `SELECT COUNT(*) AS n FROM messages m
     LEFT JOIN topic_participants p ON p.topic_id = m.topic_id AND p.user_id = ?
     WHERE m.topic_id = ? AND m.deleted_at IS NULL AND m.user_id != ? AND m.created_at > COALESCE(p.last_read_at, 0)`,
    userId,
    topic.id,
    userId,
  )?.n ?? 0);
  const starter = one<{ id: string; name: string; color: number | null }>(db, "SELECT id, name, color FROM users WHERE id = ?", topic.starter_id);
  return {
    id: topic.id,
    title: topic.title,
    createdAt: topic.created_at,
    lastActivity: topic.last_activity,
    starter: starter ? { id: starter.id, name: starter.name, color: colorHex(starter.id, starter.color) } : null,
    replyCount: Math.max(0, count - 1),
    participants: faces.map((face) => ({ id: face.id, name: face.name, color: colorHex(face.id, face.color), avatarRev: face.avatar_rev || null })),
    lastReply: last ? { name: last.name, text: plainText(last.kind, last.body).replace(/\s+/g, " ").trim().slice(0, PREVIEW_MAX) } : null,
    unread,
  };
}

function findTopic(db: DatabaseSync, id: string): TopicRow {
  const topic = one<TopicRow>(db, "SELECT * FROM topics WHERE id = ?", id);
  if (!topic) throw new ChatError(404, "topic not found");
  return topic;
}

/** Opens the circle chat of a topic for this person. A non-member sees the same 404 as a missing topic. */
function topicAccess(deps: ChatDeps, userId: string, topic: TopicRow, writing: boolean): Access {
  return accessThread(deps, userId, "circle", "", writing, topic.circle_id);
}

function mutedIds(deps: ChatDeps, chatId: string): string[] {
  return all<{ user_id: string }>(deps.db, "SELECT user_id FROM chat_mutes WHERE chat_id = ?", chatId).map((row) => row.user_id);
}

function cleanTitle(raw: unknown): string {
  const title = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim() : "";
  if (!title) throw new ChatError(400, "Give the topic a title.");
  if (title.length > TITLE_MAX) throw new ChatError(400, `Keep the title under ${TITLE_MAX + 1} characters.`);
  return title;
}

/** The circle message a topic starts from: a live person message in the circle chat that is not itself in a topic. */
function sourceMessage(deps: ChatDeps, chatId: string, raw: unknown): string | null {
  if (raw == null || raw === "") return null;
  const parent = replyTarget(deps.db, chatId, raw);
  const row = one<{ topic_id: string | null }>(deps.db, "SELECT topic_id FROM messages WHERE id = ?", parent!.id);
  if (row?.topic_id) throw new ChatError(400, "That message is already in a topic.");
  return parent!.id;
}

/** Makes a topic and its first message. With `fromMessageId` the first message quotes that circle message. */
export async function createTopic(deps: ChatDeps, user: { id: string; name: string }, body: Record<string, unknown>, requestedCircle: string | null) {
  const title = cleanTitle(body.title);
  const text = cleanText(body.text);
  const access = accessThread(deps, user.id, "circle", "", true, requestedCircle);
  const source = sourceMessage(deps, access.chat.id, body.fromMessageId);
  const now = deps.now();
  const id = crypto.randomUUID();
  deps.db.prepare("INSERT INTO topics (id, circle_id, title, starter_id, created_at, last_activity) VALUES (?, ?, ?, ?, ?, ?)").run(id, access.chat.circle_id, title, user.id, now, now);
  deps.db.prepare("INSERT INTO topic_participants (topic_id, user_id, following, last_read_at) VALUES (?, ?, 1, ?)").run(id, user.id, now);
  insertTopicMessage(deps, access, id, user.id, text, source, now);
  const recipients = topicCreateRecipients({
    memberIds: chatAudience(deps.db, access.chat).map((member) => member.id),
    starterId: user.id,
    mutedIds: mutedIds(deps, access.chat.id),
  });
  await pushTopic(deps, access.chat.circle_id, recipients, title, `${user.name} started a topic: ${text}`, id);
  return { ...topicPayload(deps, access, user.id, findTopic(deps.db, id)), topicId: id };
}

function insertTopicMessage(deps: ChatDeps, access: Access, topicId: string, userId: string, text: string, replyTo: string | null, now: number): void {
  deps.db.prepare(
    "INSERT INTO messages (id, chat_id, user_id, body, kind, created_at, reply_to, topic_id) VALUES (?, ?, ?, ?, 'text', ?, ?, ?)",
  ).run(crypto.randomUUID(), access.chat.id, userId, text, now, replyTo, topicId);
}

/** The topic thread: the shared message rendering, tagged as a topic with the viewer's follow state. */
function topicPayload(deps: ChatDeps, access: Access, userId: string, topic: TopicRow) {
  const mine = one<{ following: number }>(deps.db, "SELECT following FROM topic_participants WHERE topic_id = ? AND user_id = ?", topic.id, userId);
  return {
    ...threadPayload(deps, access, userId, topic.id),
    kind: "topic",
    refId: topic.id,
    title: topic.title,
    topic: { id: topic.id, title: topic.title, following: mine?.following === 1 },
  };
}

/** Opens a topic for reading and marks it read for the viewer. */
export function readTopic(deps: ChatDeps, userId: string, topicId: string) {
  const topic = findTopic(deps.db, topicId);
  const access = topicAccess(deps, userId, topic, false);
  deps.db.prepare(
    `INSERT INTO topic_participants (topic_id, user_id, following, last_read_at) VALUES (?, ?, 0, ?)
     ON CONFLICT(topic_id, user_id) DO UPDATE SET last_read_at = excluded.last_read_at`,
  ).run(topic.id, userId, deps.now());
  clearChatNotifications(deps.db, userId, `topic:${topic.id}`, null);
  return topicPayload(deps, access, userId, topic);
}

/** Posts a reply in a topic. Replying makes you a follower again, even after Leave. */
export async function postTopic(deps: ChatDeps, user: { id: string; name: string }, topicId: string, body: Record<string, unknown>) {
  if (body.gif != null || body.poll != null || body.bill != null) throw new ChatError(400, "Topics take text only.");
  const topic = findTopic(deps.db, topicId);
  const text = cleanText(body.text);
  const access = topicAccess(deps, user.id, topic, true);
  const parent = replyTarget(deps.db, access.chat.id, body.replyTo);
  if (parent && one<{ topic_id: string | null }>(deps.db, "SELECT topic_id FROM messages WHERE id = ?", parent.id)?.topic_id !== topic.id) {
    throw new ChatError(404, "message not found");
  }
  const now = deps.now();
  insertTopicMessage(deps, access, topic.id, user.id, text, parent?.id ?? null, now);
  deps.db.prepare("UPDATE topics SET last_activity = ? WHERE id = ?").run(now, topic.id);
  deps.db.prepare(
    `INSERT INTO topic_participants (topic_id, user_id, following, last_read_at) VALUES (?, ?, 1, ?)
     ON CONFLICT(topic_id, user_id) DO UPDATE SET following = 1, last_read_at = excluded.last_read_at`,
  ).run(topic.id, user.id, now);
  const recipients = topicReplyRecipients({
    memberIds: chatAudience(deps.db, access.chat).map((member) => member.id),
    starterId: topic.starter_id,
    repliers: all<{ user_id: string }>(deps.db, "SELECT DISTINCT user_id FROM messages WHERE topic_id = ? AND deleted_at IS NULL", topic.id).map((row) => row.user_id),
    people: all<{ user_id: string; following: number }>(deps.db, "SELECT user_id, following FROM topic_participants WHERE topic_id = ?", topic.id)
      .map((row) => ({ userId: row.user_id, following: row.following === 1 })),
    senderId: user.id,
    mutedIds: mutedIds(deps, access.chat.id),
  });
  await pushTopic(deps, topic.circle_id, recipients, topic.title, `${user.name}: ${text}`, topic.id);
  return topicPayload(deps, access, user.id, topic);
}

/** Follow or Leave. Leaving stops pushes until the person replies or follows again. */
export function followTopic(deps: ChatDeps, userId: string, topicId: string, following: unknown): { following: boolean } {
  if (typeof following !== "boolean") throw new ChatError(400, "Say whether to follow.");
  const topic = findTopic(deps.db, topicId);
  topicAccess(deps, userId, topic, false);
  deps.db.prepare(
    `INSERT INTO topic_participants (topic_id, user_id, following, last_read_at) VALUES (?, ?, ?, 0)
     ON CONFLICT(topic_id, user_id) DO UPDATE SET following = excluded.following`,
  ).run(topic.id, userId, following ? 1 : 0);
  return { following };
}

/** One push and one in-app alert per recipient, deep-linked to the topic. Never throws: the message is already saved. */
async function pushTopic(deps: ChatDeps, circleId: string, recipients: string[], title: string, text: string, topicId: string): Promise<void> {
  if (recipients.length === 0) return;
  try {
    const circle = one<{ name: string }>(deps.db, "SELECT name FROM circles WHERE id = ?", circleId);
    await notifyUsers(deps.db, deps.push, deps.now(), recipients.map((userId) => ({
      userId,
      title,
      body: text.slice(0, PUSH_BODY_MAX),
      kind: "chat",
      refId: `topic:${topicId}`,
      tag: `topic:${topicId}`,
      url: `/?chat=circle&topic=${encodeURIComponent(topicId)}`,
      skipCollapse: true,
    })), circle ? { id: circleId, name: circle.name } : null);
  } catch (error) {
    console.error("topic push failed", error instanceof Error ? error.message : error);
  }
}

/** Routes for topics. Null when the path is not one of theirs. */
export async function routeTopics(
  deps: ChatDeps,
  user: { id: string; name: string },
  method: string,
  pathname: string,
  body: Record<string, unknown>,
  requestedCircle: string | null,
): Promise<{ status: number; body: unknown } | null> {
  if (method === "POST" && pathname === "/api/circles/chat/topics") {
    return { status: 201, body: { chat: await createTopic(deps, user, body, requestedCircle) } };
  }
  const chat = /^\/api\/topics\/([^/]+)\/chat$/.exec(pathname);
  if (chat) {
    const id = decodeURIComponent(chat[1]);
    if (method === "GET") return { status: 200, body: { chat: readTopic(deps, user.id, id) } };
    if (method === "POST") return { status: 201, body: { chat: await postTopic(deps, user, id, body) } };
  }
  const follow = /^\/api\/topics\/([^/]+)\/follow$/.exec(pathname);
  if (follow && method === "POST") return { status: 200, body: followTopic(deps, user.id, decodeURIComponent(follow[1]), body.following) };
  return null;
}
