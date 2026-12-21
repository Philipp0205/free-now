import { guestCount } from "../map-pin.js";

export const GUEST_COPY = {
  label: "Bringing guests",
  bubble: (count) => `+${count} ${count === 1 ? "guest" : "guests"}`,
  of: (count, name) => `${count} ${count === 1 ? "guest" : "guests"} of ${name}`,
  coming: (count) => `${count} coming`,
};

/** Count everyone coming, including guests. */
export function attendanceText(crowd) {
  return GUEST_COPY.coming(crowd.people.length + guestCount(crowd.people));
}
