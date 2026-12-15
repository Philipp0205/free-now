import { TOPIC_COPY, TOPIC_TEXT_MAX, TOPIC_TITLE_MAX } from "./topic-copy.js";

/** A fresh sheet draft. `from` is the circle message the topic starts from, or null. */
export function newTopicDraft(from = null) {
  const plain = from && !from.gif && !from.photo && !from.poll && !from.bill;
  return { title: "", text: plain ? String(from.text || "").slice(0, TOPIC_TEXT_MAX) : "", fromId: from?.id || null, busy: false, message: "" };
}

/** The body to post, or null while the title or first message is still empty. */
export function topicPayload(draft) {
  const title = draft.title.replace(/\s+/g, " ").trim();
  const text = draft.text.trim();
  if (!title || title.length > TOPIC_TITLE_MAX || !text || text.length > TOPIC_TEXT_MAX) return null;
  return draft.fromId ? { title, text, fromMessageId: draft.fromId } : { title, text };
}

/** Messages with each topic placed after the last message at or before its start. Older than all messages goes first. Keeps order. */
export function timelineItems(messages, topics) {
  const pending = [...(topics || [])].sort((a, b) => a.createdAt - b.createdAt);
  const items = [];
  const flush = (limit) => {
    while (pending.length && pending[0].createdAt <= limit) items.push({ topic: pending.shift() });
  };
  const first = messages[0]?.at;
  if (first != null) flush(first - 1);
  messages.forEach((message, index) => {
    items.push({ message, index });
    const next = messages[index + 1]?.at;
    flush(next == null ? Infinity : next - 1);
  });
  flush(Infinity);
  return items;
}

/** The friendly line for a failed start. */
export function topicErrorText(error) {
  if (error.status === 0) return TOPIC_COPY.offline;
  return error.status === 400 && error.message ? error.message : TOPIC_COPY.failed;
}
