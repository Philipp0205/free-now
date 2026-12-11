// Pure rules for the taco speech bubble: which lines exist, which one to show, and how often. No DOM here.
import { BUBBLE_COPY } from "./taco-bubble-copy.js";

export const BUBBLE_KEY = "fn_taco_bubble";
export const MAX_PER_DAY = 3;
export const PET_COOLDOWN_MS = 20_000;
const MOOD_SHARE = 0.7;

/** Every line the current data supports. `data` is { loaded, meId, socials, plans, taco }; `isLive` tells live socials. */
export function bubbleLines(data, isLive) {
  const lines = [];
  if (!data.loaded) return lines;
  const socials = Array.isArray(data.socials) ? data.socials : null;
  const plans = Array.isArray(data.plans) ? data.plans : null;
  const free = socials ? socials.filter((s) => s?.creator?.id !== data.meId && isLive(s)).length : 0;
  if (free > 0) lines.push(BUBBLE_COPY.friendsFree(free));
  if (plans && plans.length > 0) lines.push(BUBBLE_COPY.plansComing(plans.length));
  if (socials && plans && socials.length === 0 && plans.length === 0) lines.push(BUBBLE_COPY.nothingPlanned);
  const left = Number(data.taco?.pointsToNext);
  if (left > 0 && data.taco?.next?.name) lines.push(BUBBLE_COPY.toNext(left, data.taco.next.name));
  return lines;
}

/** One line picked by `pick` in [0, 1), or null when there is none. */
export function pickBubbleLine(data, isLive, pick) {
  const lines = bubbleLines(data, isLive);
  if (!lines.length) return null;
  return lines[Math.min(lines.length - 1, Math.floor(pick * lines.length))];
}

/** The line that explains a mood reason, or null for a reason with no line. */
export const moodLine = (reason) => BUBBLE_COPY.mood[reason] ?? null;

/** The automatic line: the mood line most of the time (pick below MOOD_SHARE), else a data line; either one when only one exists. */
export function autoBubbleLine(data, isLive, pick) {
  if (!data.loaded) return null;
  const mood = moodLine(data.reason);
  if (mood && pick < MOOD_SHARE) return mood;
  const spread = mood ? (pick - MOOD_SHARE) / (1 - MOOD_SHARE) : pick;
  return pickBubbleLine(data, isLive, spread) ?? mood;
}

/** True when a pet may show the mood line: never shown, or the last one was at least 20 seconds ago. */
export const petLineAllowed = (lastAt, now) => lastAt == null || now - lastAt >= PET_COOLDOWN_MS;

/** Local day as YYYY-MM-DD. */
export function localDay(now) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** The saved { day, count } for today. Bad or old data counts as nothing shown yet. */
export function readShown(raw, now) {
  try {
    const saved = JSON.parse(raw);
    const count = Math.floor(Number(saved?.count));
    if (saved?.day === localDay(now) && count > 0) return { day: saved.day, count };
  } catch {
    // Bad JSON: start over.
  }
  return { day: localDay(now), count: 0 };
}

export const canShowToday = (shown) => shown.count < MAX_PER_DAY;
