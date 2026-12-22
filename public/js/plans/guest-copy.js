import { guestCount } from "../map-pin.js";

export const GUEST_COPY = {
  label: "Bringing guests",
  brings: (name, count) => `${name} brings ${count} ${count === 1 ? "guest" : "guests"}`,
  coming: (count) => `${count} coming`,
};

export function guestName(person) {
  return person.guests ? `${person.name} · +${person.guests}` : person.name;
}

export function guestReplyLine(person, text, mine) {
  if (!person.guests) return text;
  return text.replace(mine ? "You're" : person.name, mine ? `${guestName(person)} is` : guestName(person));
}

/** Count everyone coming, including guests. */
export function attendanceText(crowd) {
  return GUEST_COPY.coming(crowd.people.length + guestCount(crowd.people));
}
