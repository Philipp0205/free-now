/** Copy for private messages (1:1 chats). The logic and the views read these lines and never spell them out. */

export const DM_COPY = {
  /** The member sheet action that opens a conversation. */
  message: "Message",
  /** The circle chat header button and the inbox title. */
  messages: "Messages",
  messagesLabel: (unread) => (unread ? `Messages, ${unread} unread` : "Messages"),
  empty: "No messages yet. Tap someone in Circle to message them.",
  loading: "Loading…",
  unread: (count) => `${count} unread`,
  now: "now",
};
