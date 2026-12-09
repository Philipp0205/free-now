import { shortDate } from "../when.js";
import { END_COPY } from "./event-end-copy.js";
import { PHOTO_COPY } from "./event-photo-copy.js";
import { PRIVATE_COPY } from "./private-event-copy.js";

/** Pure rules for the folded fields of the create sheets. Nothing here touches the DOM. */

/** "Until 21:00", "Until Sun 7 Dec 16:00" or "" for the end draft. */
function endPart(end) {
  const text = [end?.day ? shortDate(end.day, end.day) : "", end?.until || ""].filter(Boolean).join(" ");
  return text ? `${END_COPY.until} ${text}` : "";
}

/** "Private · with Bea" for the picked friends, or "" when it is for everyone. */
function privatePart(invites, people) {
  const picked = invites?.picked;
  if (!picked || !picked.size) return "";
  const names = people.filter((person) => picked.has(person.id)).map((person) => person.name).join(", ");
  return names ? PRIVATE_COPY.withNames(names) : PRIVATE_COPY.marker;
}

/** The folded values as short parts, in field order. `fields` has hasPhoto, end, invites and people. */
function foldedParts(fields) {
  return [
    fields.hasPhoto ? PHOTO_COPY.label : "",
    endPart(fields.end),
    privatePart(fields.invites, fields.people || []),
  ].filter(Boolean);
}

/** Whether any folded field is set, so the sheet opens More options on its own. */
export function hasFoldedValue(fields) {
  return foldedParts(fields).length > 0;
}

/** The one-line summary for the closed row, like "Weekly · Private · with Bea". Empty when nothing is set. */
export function foldedSummary(fields) {
  return foldedParts(fields).join(" · ");
}
