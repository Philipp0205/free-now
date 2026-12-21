import { el } from "../lib.js";
import { isGoing } from "../map-pin.js";
import { sendReply } from "../replies.js";
import { state } from "../state.js";
import { GUEST_COPY } from "./guest-copy.js";

/** A compact RSVP control for the current member. */
export function guestSelect(kind, item, over) {
  const host = item.creator?.id === state.me.user.id;
  const mine = host ? item.creator : item.joined?.find((person) => person.id === state.me.user.id);
  if (over || (!host && !isGoing(mine))) return null;
  return el("label", { class: "rsvp-guests" }, [
    el("span", { text: GUEST_COPY.label }),
    el("select", {
      "aria-label": GUEST_COPY.label,
      onchange: (event) => void sendReply(kind, item, "in", null, Number(event.target.value)),
    }, Array.from({ length: 10 }, (_, count) => el("option", { value: String(count), text: String(count), selected: count === (mine.guests || 0) }))),
  ]);
}
