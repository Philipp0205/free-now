import { parsePlanText } from "./plan-parse.js";

/** Pure rules of the invite card: what the typed text fills in, and what a hand edit keeps. No DOM. */

/** An empty set of hand edited fields. */
export const noTouched = () => ({ date: false, time: false });

/**
 * The card fields for the typed text. A field the user set by hand keeps its `current` value.
 * The place counts as set by hand when it differs from `autoPlace`, the last place the parser wrote.
 */
export function cardFields(text, now, tz, { touched, autoPlace, current }) {
  const parsed = parsePlanText(text, now, tz);
  const placeByHand = current.place !== autoPlace;
  return {
    title: parsed.title.slice(0, 80),
    date: touched.date ? current.date : parsed.date,
    time: touched.time ? current.time : parsed.time,
    place: placeByHand ? current.place : parsed.place,
    autoPlace: placeByHand ? autoPlace : parsed.place,
  };
}

/** The extras that start open, so a value already in a draft is never hidden. `v` holds what each field has now. */
export function initialExtras(v) {
  return {
    description: Boolean(v.description),
    link: Boolean(v.link),
    end: Boolean(v.endUntil || v.endDay),
    repeat: Boolean(v.repeatKind && v.repeatKind !== "never"),
    who: Number(v.invited) > 0,
  };
}
