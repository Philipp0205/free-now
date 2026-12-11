// Pure detectors over two consecutive snapshots { circleId, plans, socials, recentPlans, recentSocials }.
// A null previous snapshot (first load) or another circle never fires.
import { hasEnded, isHost, isIn } from "./mascot-mood.js";

const sameCircle = (prev, next) => Boolean(prev) && prev.circleId === next.circleId;
const keyed = (kind, list) => (list || []).map((event) => [`${kind}:${event.id}`, event]);
const eventsOf = (snap) => [...keyed("plan", snap.plans), ...keyed("social", snap.socials)];

/** Private event where every invitee has an in reply (not maybe, not declined). The invitees list holds the host, who has no reply row. */
function everyoneIn(event) {
  const people = event.invitees;
  if (!Array.isArray(people) || !people.length) return false;
  return people.every((person) => person.id === event.creator?.id || (event.joined || []).some(
    (join) => join.id === person.id && join.reply !== "maybe" && join.reply !== "declined",
  ));
}

/** Keys of private events you host or are in that just became fully answered "in". */
export function celebrateKeys(prev, next, uid) {
  if (!sameCircle(prev, next)) return [];
  const before = new Map(eventsOf(prev));
  return eventsOf(next)
    .filter(([key, event]) => isIn(event, uid) && everyoneIn(event) && before.has(key) && !everyoneIn(before.get(key)))
    .map(([key]) => key);
}

/** Keys of events you were in that vanished without having ended or moved to the recent lists. */
export function lostKeys(prev, next, uid, now) {
  if (!sameCircle(prev, next)) return [];
  const here = new Set(eventsOf(next).map(([key]) => key));
  const recent = new Set([...keyed("plan", next.recentPlans), ...keyed("social", next.recentSocials)].map(([key]) => key));
  return eventsOf(prev)
    .filter(([key, event]) => isIn(event, uid) && !hostedSocial(key, event, uid) && !here.has(key) && !recent.has(key) && !hasEnded(event, now))
    .map(([key]) => key);
}

/** Ending your own free-now post is your choice, so it is not a loss. */
const hostedSocial = (key, event, uid) => key.startsWith("social:") && isHost(event, uid);
