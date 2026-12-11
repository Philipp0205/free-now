// Pure rules for the taco lines about the circle's heat. No DOM here. `heat` is state.me.circle.heat, `now` is ms.
import { BUBBLE_COPY } from "./taco-bubble-copy.js";
import { HUNGRY_BELOW, tummyOf } from "./taco-pet.js";

const DAY = 24 * 60 * 60 * 1000;
export const COLD_AFTER_MS = 3 * DAY;
/** One meetup is worth this many heat points, so this close to the next level one meetup is enough. */
export const ONE_MEETUP_POINTS = 10;

/** The browser-local weekday name of an instant. */
export const weekdayOf = (ms) => BUBBLE_COPY.weekdays[new Date(ms).getDay()];

/** The line for what fed the circle ("meetup", "plan" or "poll"), or null. */
export function fedLine(kind, heat) {
  if (kind === "meetup") return BUBBLE_COPY.fedMeetup(heat?.lastMeetupAt ? weekdayOf(heat.lastMeetupAt) : "the meetup");
  return { plan: BUBBLE_COPY.fedPlan, poll: BUBBLE_COPY.fedPoll }[kind] ?? null;
}

/** The first-person line about the next level: one more meetup, or a couple. Nothing at max level or far away. */
export function nextLevelLine(heat) {
  if (!heat?.next || !(heat.toNext > 0) || heat.toNext > 3 * ONE_MEETUP_POINTS) return null;
  return heat.toNext <= ONE_MEETUP_POINTS ? BUBBLE_COPY.nextMeetup(heat.next.name) : BUBBLE_COPY.nextMeetups(heat.next.name);
}

/** What the taco needs right now, as lines: a hungry tummy wants a meetup. Empty without a tummy. */
export function needLines(heat) {
  const tummy = tummyOf(heat);
  return tummy != null && tummy < HUNGRY_BELOW ? [BUBBLE_COPY.hungry] : [];
}

/** Lines that teach how circle heat works: the explainers, the needs and the next level. Never about a person. */
export function teachLines(heat) {
  if (!heat || !Number.isFinite(heat.level)) return [];
  return [...BUBBLE_COPY.explainers, ...needLines(heat), nextLevelLine(heat)].filter(Boolean);
}

/** Every other heat line the circle's heat supports (see teachLines for the explainers). Nothing without heat. */
export function heatLines(heat, now) {
  if (!heat || !Number.isFinite(heat.level)) return [];
  const lines = [];
  if (heat.plansThisWeek >= 2 && heat.level >= 3) lines.push(BUBBLE_COPY.sizzling(heat.plansThisWeek));
  const quiet = heat.lastMeetupAt == null || now - heat.lastMeetupAt > COLD_AFTER_MS;
  if (quiet) lines.push(heat.lastMeetupAt == null ? BUBBLE_COPY.coldQuiet : BUBBLE_COPY.coldSince(weekdayOf(heat.lastMeetupAt)));
  if (heat.praise?.name) lines.push(BUBBLE_COPY.praise(heat.praise.name, weekdayOf(heat.praise.at)));
  return lines;
}

