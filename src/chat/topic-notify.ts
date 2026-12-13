/** Who hears about a topic. Pure: the caller reads the rows, this only decides. */

export type TopicPerson = { userId: string; following: boolean };

/** A new topic goes to every circle member except the starter, minus anyone who muted the circle chat. */
export function topicCreateRecipients(input: { memberIds: string[]; starterId: string; mutedIds: Iterable<string> }): string[] {
  const muted = new Set(input.mutedIds);
  return input.memberIds.filter((id) => id !== input.starterId && !muted.has(id));
}

/**
 * A reply goes to the topic's participants: the starter, anyone who replied and anyone following.
 * Someone who left (following = 0 after an explicit Leave) is out until they reply or follow again.
 * Never the sender, never someone who muted the circle chat, never someone no longer in the circle.
 */
export function topicReplyRecipients(input: {
  memberIds: string[];
  starterId: string;
  repliers: string[];
  people: TopicPerson[];
  senderId: string;
  mutedIds: Iterable<string>;
}): string[] {
  const muted = new Set(input.mutedIds);
  const left = new Set(input.people.filter((person) => !person.following).map((person) => person.userId));
  const joined = new Set([input.starterId, ...input.repliers, ...input.people.filter((person) => person.following).map((person) => person.userId)]);
  return input.memberIds.filter((id) => joined.has(id) && !left.has(id) && id !== input.senderId && !muted.has(id));
}
