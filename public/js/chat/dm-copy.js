/** Copy for private messages (1:1 chats). The logic and the views read these lines and never spell them out. */

export const DM_COPY = {
  /** The member sheet action that opens a conversation. */
  message: "Message",
  /** The circle chat header button and the inbox title. */
  messages: "Private messages",
  messagesLabel: (unread) => (unread ? `Private messages, ${unread} unread` : "Private messages"),
  /** The Chat tab's number badge: unread private messages only. */
  tabBadge: (count) => `${count} new private ${count === 1 ? "message" : "messages"}`,
  /** The Chat tab's small dot: unread circle chat. */
  tabDot: "New circle messages",
  /** The Chat tab's accessible name with what is new. */
  tabLabel: (dms, circle) => ["Chat", dms ? `${dms} private ${dms === 1 ? "message" : "messages"}` : "", circle ? "new circle messages" : ""].filter(Boolean).join(", "),
  empty: "No messages yet. Tap someone in Circle to message them.",
  loading: "Loading…",
  unread: (count) => `${count} unread`,
  now: "now",
};
