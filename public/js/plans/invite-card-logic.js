import { parsePlanText } from "./plan-parse.js";
import { zonedParts } from "../when.js";

/** Pure rules of the invite card: what the typed text fills in, and what a hand edit keeps. No DOM. */

/** An empty set of hand edited fields. */
export const noTouched = () => ({ title: false, date: false, time: false });

/**
 * The card fields for the typed text. A field the user set by hand keeps its `current` value.
 * The place counts as set by hand when it differs from `autoPlace`, the last place the parser wrote.
 */
export function cardFields(text, now, tz, { touched, autoPlace, current }) {
  const parsed = parsePlanText(text, now, tz);
  const placeByHand = current.place !== autoPlace;
  return {
    title: touched.title ? current.title : parsed.title.slice(0, 80),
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

/** How far ahead a typed time still counts as "now". */
export const NOW_WINDOW_MIN = 60;

/**
 * "now" or "later" for a plan card. No day and no time, or today with no time, or a time from now up to
 * about an hour ahead today is "now". Any other day, a day with no time on another day, or a later time is "later".
 */
export function planKind(date, time, now, tz) {
  const here = zonedParts(now, tz);
  if (date && date !== here.day) return "later";
  const match = /^(\d{2}):(\d{2})$/.exec(time || "");
  if (!match) return "now";
  const ahead = Number(match[1]) * 60 + Number(match[2]) - (here.hour * 60 + here.minute);
  return ahead >= 0 && ahead <= NOW_WINDOW_MIN ? "now" : "later";
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Fri 18 Dec · 20:00" for a "YYYY-MM-DD" day and an optional "HH:MM"; the day alone without a time, "" without a day. */
export function whenLine(day, time) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day || "")) return "";
  const [year, month, date] = day.split("-").map(Number);
  const weekday = DAYS[new Date(Date.UTC(year, month - 1, date)).getUTCDay()];
  const text = `${weekday} ${date} ${MONTHS[month - 1]}`;
  return time ? `${text} \u00b7 ${time}` : text;
}
