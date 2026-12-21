/**
 * Pure rules for what a map pin shows: is a social live now, the day label under a
 * pin for later, and who is in the crowd on a plan pin. No DOM, no app state, so the
 * rules can be tested with a frozen clock.
 */
import { clockText, dayLabel, shortDate, zonedInstant, zonedParts } from "./when.js";

/** When a social stops being live: its expiry, or its end when that comes first. */
function socialLiveEnd(social) {
  const ends = [social?.expiresAt, social?.endsAt].map(Number).filter((ms) => Number.isFinite(ms) && ms > 0);
  return ends.length ? Math.min(...ends) : 0;
}

/** "now" while a free-now social runs, "later" before it starts, "ended" once it is past. */
export function socialPinState(social, now = Date.now()) {
  if (!social || !(socialLiveEnd(social) > now)) return "ended";
  if (social.startsAt && social.startsAt > now) return "later";
  return "now";
}

/**
 * The map's now rule for any event. A live social is now. A plan with a time is now only between its start
 * and its end, so a plan without an end is never now. An all-day plan over several days is now on each of its days.
 * Cards and compact rows use this.
 */
export function eventIsNow(kind, item, now = Date.now(), tz = "Europe/Berlin") {
  if (kind === "social") return socialPinState(item, now) === "now";
  if (item?.endsOn && !item.time) {
    const today = zonedParts(now, tz).day;
    return item.forDate <= today && today <= item.endsOn;
  }
  if (!item?.endsAt || !item.time) return false;
  const start = zonedInstant(item.forDate, item.time, tz);
  return start <= now && now < item.endsAt;
}

/**
 * The label under a pin, in words the app already uses: "Later today 19:00" while the
 * time is still ahead, "Today" once it has passed, "Tomorrow", then "Sat 14 Nov".
 * "" for a day already past, unless `endsOn` says the event is still on: that is "Today".
 * Days follow the app timezone, not the phone's.
 */
export function pinWhenLabel(day, time, now = Date.now(), tz = "Europe/Berlin", endsOn = "") {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day || "")) return "";
  const today = zonedParts(now, tz);
  if (day < today.day) return endsOn && endsOn >= today.day ? "Today" : "";
  if (day === today.day) {
    const clock = /^\d{2}:\d{2}$/.test(time || "") ? time : "";
    return clock && clock > clockText(today.hour, today.minute) ? `Later today ${clock}` : "Today";
  }
  const label = dayLabel(day, today.day);
  return label === "Tomorrow" ? label : shortDate(day, today.day);
}

/** Plans keep their day label. A social that has not started shows when it starts; a live one shows none. */
export function pinLabel(kind, item, now = Date.now(), tz = "Europe/Berlin") {
  if (kind === "plan") return pinWhenLabel(item?.forDate, item?.time, now, tz, item?.endsOn || "");
  if (socialPinState(item, now) !== "later") return "";
  const start = zonedParts(item.startsAt, tz);
  return pinWhenLabel(start.day, clockText(start.hour, start.minute), now, tz);
}

/** Only In counts as going. Maybe and Can't stay off the pin. */
export function isGoing(person) {
  return person?.reply === "coming" || person?.reply === "join" || person?.reply === "in";
}

/** Extra people attached to coming replies only. */
export function guestCount(people) {
  return (people || []).reduce((total, person) => total + (person && (person.reply == null || isGoing(person)) ? (person.guests || 0) : 0), 0);
}

/** Host first, then everyone In, each person once. `faces` is capped; `more` is the rest. */
export function goingCrowd(host, joined = [], cap = 3) {
  const people = [];
  const seen = new Set();
  for (const person of [host, ...(joined || []).filter(isGoing)]) {
    if (!person?.id || seen.has(person.id)) continue;
    seen.add(person.id);
    people.push(person);
  }
  const faces = people.slice(0, cap);
  const guests = guestCount(people);
  return { faces, more: people.length - faces.length + guests, total: people.length + guests };
}

/**
 * Who an event card shows versus the details. `people` is the host and everyone In, each once,
 * and `stack` is the first `cap` of them with `more` for the rest. `listed` is the In replies the
 * card lists. `maybe` and `cant` are their own groups, never counted as In.
 */
export function cardCrowd(host, joined = [], cap = 6) {
  const people = [];
  const listed = [];
  const maybe = [];
  const cant = [];
  const seen = new Set();
  for (const person of [host, ...(joined || [])]) {
    if (!person?.id || seen.has(person.id)) continue;
    seen.add(person.id);
    if (person !== host && person.reply === "declined") cant.push(person);
    else if (person !== host && person.reply === "maybe") maybe.push(person);
    else {
      people.push(person);
      if (person !== host && isGoing(person)) listed.push(person);
    }
  }
  const stack = people.slice(0, cap);
  return { people, stack, more: people.length - stack.length, listed, maybe, cant };
}
