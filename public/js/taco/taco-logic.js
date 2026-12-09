// Pure taco helpers. No DOM, so they can be tested alone.
import { TACO_COPY } from "./taco-copy.js";

export const TACO_SEEN_KEY = "fn_taco_level_seen";

/** The toast text for reaching a level, or "" when there is nothing to say. */
export function levelUpMessage(taco) {
  return taco && taco.level > 0 ? TACO_COPY.levelUp(taco.name) : "";
}

/** True only when a level was stored before and the new one is higher. A first load stays silent. */
export function shouldCelebrate(prevSeenLevel, currentLevel) {
  if (prevSeenLevel == null || !Number.isFinite(prevSeenLevel) || !Number.isFinite(currentLevel)) return false;
  return currentLevel > prevSeenLevel;
}

/** The stored level, or null when none was stored yet. */
export function readSeenLevel(storage) {
  try {
    const raw = storage.getItem(TACO_SEEN_KEY);
    if (raw == null || raw === "") return null;
    const level = Number(raw);
    return Number.isInteger(level) && level >= 0 ? level : null;
  } catch {
    return null;
  }
}

export function writeSeenLevel(storage, level) {
  try {
    storage.setItem(TACO_SEEN_KEY, String(level));
  } catch {
    /* private mode: no toast memory, no harm */
  }
}
