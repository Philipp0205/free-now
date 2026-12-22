import { parsePlanText } from "./plan-parse.js";
import { zonedParts } from "../when.js";

/** Pure rules of the invite card: what the typed text fills in, and what a hand edit keeps. No DOM. */

/** An empty set of hand edited fields. */
export const noTouched = () => ({ title: false, date: false, time: false });

/** What the parser last wrote into the fields that have no `touched` flag. A field whose value differs from it was changed by hand. */
export const noAuto = () => ({ description: "", link: "", repeat: "", who: "" });

/** The friend ids of a "who" value ("id,id", sorted) as a list. */
export const whoIds = (who) => (who ? who.split(",") : []);

const plusDay = (day, count) => new Date(Date.parse(`${day}T00:00:00Z`) + count * 86400000).toISOString().slice(0, 10);

/** The day a typed repeat starts: its own day, else today. A time that has passed today moves it to the next turn of the repeat. */
function startDay(parsed, now, tz) {
  if (!parsed.repeat) return parsed.date;
  const here = zonedParts(now, tz);
  const date = parsed.date || here.day;
  const passed = parsed.time && date === here.day && parsed.time < `${String(here.hour).padStart(2, "0")}:${String(here.minute).padStart(2, "0")}`;
  return passed ? plusDay(date, parsed.repeat === "weekly" ? 7 : 1) : date;
}

/**
 * The card fields for the typed text. A field the user set by hand keeps its `current` value.
 * The place, description, link, repeat and who count as set by hand when they differ from what the parser last wrote
 * (`autoPlace`, `auto`). `people` are the circle friends a "with a, b" can name; `current.who` is a sorted "id,id" string.
 */
export function cardFields(text, now, tz, { touched, autoPlace, current, people = [], auto = noAuto() }) {
  const parsed = parsePlanText(text, now, tz, people);
  const placeByHand = current.place !== autoPlace;
  const read = { description: parsed.description, link: parsed.link, repeat: parsed.repeat, who: parsed.who.map((p) => p.id).sort().join(",") };
  const byHand = (key) => (current[key] ?? "") !== auto[key];
  const keep = (key) => (byHand(key) ? current[key] : read[key]);
  return {
    title: touched.title ? current.title : parsed.title.slice(0, 80),
    date: touched.date ? current.date : startDay(parsed, now, tz),
    time: touched.time ? current.time : parsed.time,
    place: placeByHand ? current.place : parsed.place,
    autoPlace: placeByHand ? autoPlace : parsed.place,
    description: keep("description"),
    link: keep("link"),
    repeat: keep("repeat"),
    who: keep("who"),
    everyone: parsed.spans.some((span) => span.kind === "who" && span.everyone),
    unmatched: parsed.unmatched,
    auto: Object.fromEntries(Object.keys(auto).map((key) => [key, byHand(key) ? auto[key] : read[key]])),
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
