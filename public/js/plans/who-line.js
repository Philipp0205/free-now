import { WHO_LINE_COPY as COPY } from "./who-line-copy.js";

/** Most names shown for one group before "and N more". A group of seven still lists everyone, so it never says "and 1 more". */
const WHO_LINE_MAX = 6;
const WHO_LINE_ALL = 7;

/** Names for one group, the viewer ("You") first. Past WHO_LINE_MAX it shows six and "and N more". */
function groupNames(group, viewerId) {
  const mine = group.filter((person) => person.id === viewerId);
  const others = group.filter((person) => person.id !== viewerId);
  return [...mine.map(() => COPY.you), ...others.map((person) => person.name)];
}

/** "A", "A and B", "A, B and C", or six names then "and N more" for a long list. */
function joinNames(names) {
  if (names.length > WHO_LINE_ALL) {
    return `${names.slice(0, WHO_LINE_MAX).join(", ")} ${COPY.more(names.length - WHO_LINE_MAX)}`;
  }
  if (names.length < 2) return names[0] || "";
  return `${names.slice(0, -1).join(", ")} ${COPY.and} ${names.at(-1)}`;
}

/** The in-group text: "Kruno is in", "You're in", "A, B and C are in". */
function inText(names) {
  if (!names.length) return "";
  return names.length === 1 ? COPY.inOne(names[0]) : COPY.inMany(joinNames(names));
}

/** The maybe text. Alone it reads like the in-group ("Vicky is maybe"), after it short ("Vicky maybe"). */
function maybeText(names, alone) {
  if (!names.length) return "";
  if (!alone) return COPY.maybeShort(joinNames(names));
  return names.length === 1 ? COPY.maybeOne(names[0]) : COPY.maybeMany(joinNames(names));
}

/**
 * One compact line for the who-row from people with id, name and reply. "You" leads each group,
 * the others keep their order. Maybes follow after " · ". Declined people are left out. Empty string when nobody is listed.
 */
export function whoLine(people, viewerId) {
  const list = (people || []).filter((person) => person.reply !== "declined");
  const going = groupNames(list.filter((person) => person.reply !== "maybe"), viewerId);
  const maybe = groupNames(list.filter((person) => person.reply === "maybe"), viewerId);
  return [inText(going), maybeText(maybe, !going.length)].filter(Boolean).join(COPY.separator);
}
