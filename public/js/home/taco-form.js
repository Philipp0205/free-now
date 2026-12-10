// Pure rules for the mascot's evolution forms. No DOM here.
export const FORMS = ["baby", "kid", "teen", "hero", "legendary"];
export const FORM_KEY = "fn_taco_form_seen";
const FORM_OF_LEVEL = [0, 1, 1, 2, 2, 3, 4];

/** The taco level from /api/me, clamped to 0..6 (anything else is 0). */
export function tacoLevel(taco) {
  const level = Math.floor(Number(taco?.level));
  return level >= 1 ? Math.min(level, FORM_OF_LEVEL.length - 1) : 0;
}

/** Form index 0..4 for a level: baby 0, kid 1-2, teen 3-4, hero 5, legendary 6. */
export const formIndexForLevel = (level) => FORM_OF_LEVEL[tacoLevel({ level })];

/** The stored form index, or -1 when nothing usable is stored. */
export function parseStoredForm(raw) {
  if (raw == null || !/^\d$/.test(String(raw))) return -1;
  const index = Number(raw);
  return index < FORMS.length ? index : -1;
}

/** True when the taco just grew into a higher form. Nothing stored (first load) is silent. */
export const shouldEvolve = (stored, current) => stored >= 0 && stored < current;
