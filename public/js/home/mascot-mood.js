// Pure mascot rules: no DOM, no state. Local time is the browser's, `now` is passed in so tests can fix it.
const TEN_MINUTES = 10 * 60 * 1000;
const OUT_REPLIES = ["declined", "maybe"];

/** YYYY-MM-DD of an instant in the browser's local time. */
export function dayKey(ms) {
  const d = new Date(ms);
  const two = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

export const isHost = (event, uid) => event.creator?.id === uid;

/** You are in when you host it, or your own reply is not declined or maybe. */
export function isIn(event, uid) {
  if (isHost(event, uid)) return true;
  const mine = (event.joined || []).find((join) => join.id === uid);
  return Boolean(mine) && !OUT_REPLIES.includes(mine.reply);
}

/** Whether an event is over at `now`. A plan with no end runs until the end of its last day. */
export function hasEnded(event, now) {
  if (event.expiresAt != null) return event.expiresAt <= now;
  if (event.endedAt != null) return true;
  if (event.endsAt != null) return event.endsAt <= now;
  return (event.endsOn || event.forDate) < dayKey(now);
}

/** Whether an event that is not over happens on the local day of `now` (a social with no start is live now). */
function isToday(event, now) {
  if (hasEnded(event, now)) return false;
  if (event.expiresAt != null) return !event.startsAt || dayKey(event.startsAt) <= dayKey(now);
  const today = dayKey(now);
  return event.forDate <= today && (event.endsOn || event.forDate) >= today;
}

const isLive = (social, uid, now) => isHost(social, uid) && (!social.startsAt || social.startsAt <= now) && social.expiresAt > now;

/** Someone other than you joined an event you host in the last 10 minutes. */
function freshJoin(events, uid, now) {
  return events.some((event) => isHost(event, uid) && (event.joined || []).some(
    (join) => join.id !== uid && !OUT_REPLIES.includes(join.reply) && join.joinedAt != null && now - join.joinedAt <= TEN_MINUTES && join.joinedAt <= now + 60000,
  ));
}

/** Why the mascot feels what it feels: today, joined, late, maybe, quiet, or none (not signed in). "sad" is added by the caller. */
export function moodReason({ me, plans, socials, now }) {
  const uid = me?.user?.id;
  if (!uid) return "none";
  const all = [...(plans || []), ...(socials || [])];
  if (all.some((event) => isIn(event, uid) && isToday(event, now))) return "today";
  if (freshJoin(all, uid, now)) return "joined";
  const hour = new Date(now).getHours();
  if ((hour >= 23 || hour < 6) && !(socials || []).some((social) => isLive(social, uid, now))) return "late";
  return all.some((event) => maybeToday(event, uid, now)) ? "maybe" : "quiet";
}

const MOOD_OF = { today: "excited", joined: "excited", late: "sleepy", maybe: "neutral", quiet: "hungry", cosy: "sleepy", sad: "sad" };

/** At heat 0 a quiet day is cosy, not hungry: the circle taco naps. Every other reason keeps its own mood. */
export const heatReason = (reason, heatLevel) => (reason === "quiet" && heatLevel === 0 ? "cosy" : reason);

/** The mood a reason gives; unknown reasons are neutral. */
export const moodOfReason = (reason) => MOOD_OF[reason] ?? "neutral";

/** "sad" is added by the caller (it is transient). Order: excited, sleepy, hungry, neutral. */
export const moodFor = (args) => moodOfReason(moodReason(args));

/** A "maybe" on an event today: not in, not hungry either. */
const maybeToday = (event, uid, now) => isToday(event, now) && (event.joined || []).some((join) => join.id === uid && join.reply === "maybe");
