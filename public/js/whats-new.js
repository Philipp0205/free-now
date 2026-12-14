/**
 * What's new: pure helpers over public/whats-new.json.
 * Entries are newest first. The seen id is the newest entry the user has already seen.
 */

const ID_RE = /^[a-z0-9-]{1,64}$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const SEEN_KEY = "fn_whats_new_seen";

export function validId(id) {
  return typeof id === "string" && ID_RE.test(id);
}

/** Only well-formed entries survive, so a bad edit to the JSON cannot break the app. */
export function normalizeEntries(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (entry) =>
      entry &&
      validId(entry.id) &&
      typeof entry.title === "string" &&
      entry.title.trim() &&
      typeof entry.date === "string" &&
      Array.isArray(entry.bullets) &&
      entry.bullets.length > 0 &&
      entry.bullets.every((bullet) => typeof bullet === "string" && bullet.trim()),
  );
}

export function latestId(entries) {
  return entries?.[0]?.id ?? null;
}

/**
 * Entries the user has not seen yet.
 * Nothing seen: all of them. An id this client does not know (a newer release): none.
 */
export function unseenEntries(entries, seenId) {
  if (!Array.isArray(entries) || !entries.length) return [];
  if (!seenId) return entries.slice();
  const index = seenIndex(entries, seenId);
  if (index < 0) return [];
  return entries.slice(0, index);
}

/**
 * Where a seen id sits in the list. -1 means a newer release this client does not know yet.
 * An id that is not in the list but is dated before the newest entry was removed from the file later:
 * everything dated on or after its day counts as unseen.
 */
function seenIndex(entries, id) {
  const index = entries.findIndex((entry) => entry.id === id);
  if (index >= 0) return index;
  const day = DATE_RE.test(String(id).slice(0, 10)) ? String(id).slice(0, 10) : "";
  if (!day || !(day < String(entries[0]?.date || ""))) return -1;
  const older = entries.findIndex((entry) => String(entry.date) < day);
  return older < 0 ? entries.length : older;
}

function rank(entries, id) {
  if (!id) return Number.POSITIVE_INFINITY;
  return seenIndex(entries, id);
}

export const DIGEST_MAX = 5;
export const SHOWN_KEY = "fn_whats_new_shown_at";
export const DIGEST_GAP_MS = 48 * 60 * 60 * 1000;

/** The auto dialog is one calm digest: the newest titles, plus a count of the rest. */
export function digestOf(fresh) {
  const extra = Math.max(0, fresh.length - DIGEST_MAX);
  return {
    highlights: fresh.slice(0, DIGEST_MAX).map((entry) => entry.title),
    more: extra ? `and ${extra} smaller ${extra === 1 ? "fix" : "fixes"}` : "",
  };
}

/** The auto dialog may show when it was never shown, or the last showing was 48 hours ago or more. */
export function digestDue(shownAt, now) {
  const last = Number(shownAt);
  if (!shownAt || !Number.isFinite(last)) return true;
  return now - last >= DIGEST_GAP_MS;
}

/** The newer of two seen ids. Unknown ids count as newer than any known entry. */
export function newerSeen(entries, a, b) {
  const left = a || null;
  const right = b || null;
  return rank(entries, right) < rank(entries, left) ? right : left;
}

/** "2026-11-05" → "5 Nov 2026". Anything else is shown as written. */
export function formatEntryDate(date) {
  const match = DATE_RE.exec(String(date || ""));
  if (!match) return String(date || "");
  const month = MONTHS[Number(match[2]) - 1];
  if (!month) return String(date);
  return `${Number(match[3])} ${month} ${match[1]}`;
}
