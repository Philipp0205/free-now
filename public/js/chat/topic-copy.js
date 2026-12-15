/** Copy for topics (threads) in the circle chat. */
export const TOPIC_COPY = {
  newTopic: "New topic",
  startTopic: "Start topic",
  sheetTitle: "New topic",
  sheetHelp: "A thread for one subject. Only people who join it get pinged.",
  titleLabel: "Title",
  titlePlaceholder: "What is it about?",
  textLabel: "First message",
  textPlaceholder: "Say something to start it",
  post: "Start",
  posting: "Starting…",
  cancel: "Cancel",
  follow: "Follow",
  leave: "Leave",
  topicsLabel: "Topics",
  topicsButtonLabel: (count, unread) => `Topics, ${count}${unread ? `, ${unread} unread` : ""}`,
  listTitle: "Topics",
  close: "Close",
  startedBy: (name) => `Started by ${name}`,
  loading: "Loading…",
  failed: "Couldn't start the topic. Try again.",
  offline: "You're offline. Try again in a moment.",
  followFailed: "Couldn't change that. Try again.",
  replies: (count) => (count === 1 ? "1 reply" : `${count} replies`),
  unread: (count) => `${count} unread`,
  cardLabel: (title, replies, unread) => `Topic: ${title}, ${replies}${unread ? `, ${unread}` : ""}`,
  lastReply: (name, text) => `${name}: ${text}`,
};

export const TOPIC_TITLE_MAX = 80;
export const TOPIC_TEXT_MAX = 1000;
