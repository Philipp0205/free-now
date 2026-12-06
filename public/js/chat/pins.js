import { PIN_LABEL_GIF, PIN_LABEL_PHOTO, PIN_LABEL_POLL } from "./chat-copy.js";

/** The pinned messages that are loaded in the thread, newest pin first. A pin outside the loaded window is skipped. */
export function pinnedMessages(thread) {
  const byId = new Map((thread?.messages || []).map((message) => [message.id, message]));
  return (thread?.pins || []).map((id) => byId.get(id)).filter(Boolean);
}

/** One line for the pinned bar: the words, or a short label for a GIF, photo or poll. */
export function pinPreview(message) {
  if (message.poll) return PIN_LABEL_POLL;
  if (message.photo) return PIN_LABEL_PHOTO;
  if (message.gif) return PIN_LABEL_GIF;
  return message.text.replace(/\s+/g, " ").trim();
}

/** The cycle position kept inside the list, so a pin that went away never leaves the bar pointing at nothing. */
export function pinSlot(at, count) {
  return count > 0 ? ((at % count) + count) % count : 0;
}
