/** Words for the compact who's-in line on a card. */
export const WHO_LINE_COPY = {
  you: "You",
  and: "and",
  separator: " · ",
  /** "and 3 more" after the shown names of a long list. */
  more: (count) => `and ${count} more`,
  /** One person says "is", several say "are". The viewer alone says "You're". */
  inOne: (name) => (name === "You" ? "You're in" : `${name} is in`),
  inMany: (names) => `${names} are in`,
  maybeOne: (name) => (name === "You" ? "You're maybe" : `${name} is maybe`),
  maybeMany: (names) => `${names} are maybe`,
  /** The maybes after the in-group: no verb, to stay short. */
  maybeShort: (names) => `${names} maybe`,
};
