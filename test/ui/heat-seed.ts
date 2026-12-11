import type { DatabaseSync } from "node:sqlite";

const HOUR = 60 * 60 * 1000;

/** `count` happened meetups in a circle (the host plus the guests, 2 hours ago), each worth about 10 circle heat. Fake rows shaped like the API's. */
export function seedMeetups(db: DatabaseSync, circleId: string, hostId: string, guestIds: string[], count: number, hoursAgo = 2): void {
  const now = Date.now();
  for (let i = 0; i < count; i += 1) {
    const id = `heat-meetup-${circleId}-${i}-${hoursAgo}`;
    const start = now - hoursAgo * HOUR;
    db.prepare(
      "INSERT INTO socials (id, circle_id, creator_id, created_at, expires_at, last_notified_at, starts_at, note) VALUES (?, ?, ?, ?, ?, ?, ?, 'Taco night')",
    ).run(id, circleId, hostId, now - 40 * 24 * HOUR, start + HOUR, start, start);
    for (const guest of guestIds) db.prepare("INSERT INTO social_joins (social_id, user_id, joined_at, reply) VALUES (?, ?, ?, 'join')").run(id, guest, start);
  }
}

/** `count` chat messages by one person in the circle chat, quiet: own messages are never unread. 5 messages are worth 1 heat. */
export function seedChat(db: DatabaseSync, circleId: string, userId: string, count: number): void {
  const now = Date.now();
  db.prepare("INSERT OR IGNORE INTO chats (id, circle_id, kind, ref_id, title, created_at) VALUES (?, ?, 'circle', '', 'Circle chat', ?)").run(`heat-chat-${circleId}`, circleId, now);
  const insert = db.prepare("INSERT INTO messages (id, chat_id, user_id, body, kind, created_at) VALUES (?, ?, ?, 'hello', 'text', ?)");
  for (let i = 0; i < count; i += 1) insert.run(`heat-msg-${circleId}-${userId}-${i}`, `heat-chat-${circleId}`, userId, now - 1000 - i);
}
