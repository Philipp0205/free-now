// Pure rules for the taco speech bubble: which lines exist and which one comes next. No DOM here.
import { BUBBLE_COPY } from "./taco-bubble-copy.js";
import { heatLines, needLines, teachLines } from "./taco-heat-lines.js";

export const PET_COOLDOWN_MS = 20_000;
export const ROTATE_MS = 7000;

/** Every line the current data supports. `data` is { loaded, meId, socials, plans, heat, now, spontiLines }; `isLive` tells live socials. */
export function bubbleLines(data, isLive) {
  const lines = [];
  if (!data.loaded) return lines;
  const socials = Array.isArray(data.socials) ? data.socials : null;
  const plans = Array.isArray(data.plans) ? data.plans : null;
  const free = socials ? socials.filter((s) => s?.creator?.id !== data.meId && isLive(s)).length : 0;
  if (free > 0) lines.push(BUBBLE_COPY.friendsFree(free));
  if (plans && plans.length > 0) lines.push(BUBBLE_COPY.plansComing(plans.length));
  if (socials && plans && socials.length === 0 && plans.length === 0) lines.push(BUBBLE_COPY.nothingPlanned);
  lines.push(...teachLines(data.heat), ...heatLines(data.heat, data.now ?? Date.now()));
  lines.push(...circleBubbleLines(data));
  return lines;
}

/** Lines the circle adds to the bubble, kept as their own list so other circle lines can join here too. */
export function circleBubbleLines(data) {
  return spontiBubbleLines(data.spontiLines);
}

/** Lines taught to Sponti, as the line plus who taught it. */
export const spontiBubbleLines = (spontiLines) => (spontiLines ?? []).map((taught) => BUBBLE_COPY.taught(taught.text, taught.author));

/** The taught line (from the circle's spontiLines) that a shown bubble line came from, if any. */
export const taughtLineFor = (spontiLines, shown) => (spontiLines ?? []).find((l) => BUBBLE_COPY.taught(l.text, l.author) === shown) ?? null;

/** The line that explains a mood reason, or null for a reason with no line. */
export const moodLine = (reason) => BUBBLE_COPY.mood[reason] ?? null;

/** True while the taco should explain itself first: heat at level 1 or lower, or a fresh level change (`data.levelChanged`). */
export const teachBoosted = (data) => Boolean(data.levelChanged) || (Number.isFinite(data.heat?.level) && data.heat.level <= 1);

/** The rotation: the mood line first (when there is one), then, while the taco is teaching, the heat explainers and needs, then every data line. Empty until the data is loaded. */
export function rotationLines(data, isLive) {
  if (!data.loaded) return [];
  const mood = moodLine(data.reason);
  const teach = teachBoosted(data) ? teachLines(data.heat) : [];
  return [...new Set([...(mood ? [mood] : []), ...teach, ...bubbleLines(data, isLive)])];
}

/** The line for a pet: what the taco needs (hungry), else an explainer or its next level. Null without heat. */
export function petTeachLine(heat, pick) {
  const need = needLines(heat);
  if (need.length) return need[0];
  const pool = teachLines(heat).filter((line) => !need.includes(line));
  return pool.length ? pool[Math.min(pool.length - 1, Math.floor(pick * pool.length))] : null;
}

/** The line after `current` in the cycle (the first one when current is not in it), never the same line unless it is the only one. */
export function nextLine(lines, current) {
  if (!lines.length) return null;
  const at = lines.indexOf(current);
  return lines[(at + 1) % lines.length];
}

/** True when a pet may show the mood line: never shown, or the last one was at least 20 seconds ago. */
export const petLineAllowed = (lastAt, now) => lastAt == null || now - lastAt >= PET_COOLDOWN_MS;
