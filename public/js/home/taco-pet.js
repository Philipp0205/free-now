// Pure rules for the circle taco as a group pet. No DOM here. `heat` is state.me.circle.heat.
export const HUNGRY_BELOW = 45;

/** The tummy of a heat payload as 0..100, or null when the server sent none. */
export function tummyOf(heat) {
  const tummy = Number(heat?.tummy);
  return Number.isFinite(tummy) ? Math.max(0, Math.min(100, tummy)) : null;
}

/** sleepy (<15), content (<45), happy (<80) or ecstatic (>=80). Never sad. Null without a tummy. */
export function petMood(tummy) {
  if (tummy == null) return null;
  if (tummy < 15) return "sleepy";
  if (tummy < HUNGRY_BELOW) return "content";
  return tummy < 80 ? "happy" : "ecstatic";
}

/** A small signature of what fed the circle: counts plus the last meetup. Only ever compared, never shown. */
export function fedSignature(heat) {
  if (!heat) return null;
  return { meetups: heat.meetupsThisWeek ?? 0, plans: heat.plansThisWeek ?? 0, polls: heat.pollsThisWeek ?? 0, last: heat.lastMeetupAt ?? 0 };
}

/** What fed the circle since `saved` was stored: "meetup", "plan", "poll" or null. A first load (no saved) is null. */
export function fedSince(saved, heat) {
  const now = fedSignature(heat);
  if (!saved || !now) return null;
  if (now.last > (saved.last ?? 0) || now.meetups > (saved.meetups ?? 0)) return "meetup";
  if (now.plans > (saved.plans ?? 0)) return "plan";
  return now.polls > (saved.polls ?? 0) ? "poll" : null;
}

/** True when the heat level differs from the one this device saw last. Nothing saved yet is no change. */
export const levelChanged = (savedLevel, heat) => Number.isFinite(savedLevel) && Number.isFinite(heat?.level) && savedLevel !== heat.level;
