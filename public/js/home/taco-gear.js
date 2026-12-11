// Pure rules for the level gear: which pieces a level wears. No DOM here.
import { GEAR } from "./taco-gear-art.js";

const MAX_LEVEL = 6;

/** A heat or taco level from an object with `level`, clamped to 0..6 (anything else is 0). */
export function tacoLevel(taco) {
  const level = Math.floor(Number(taco?.level));
  return level >= 1 ? Math.min(level, MAX_LEVEL) : 0;
}

/** The gear pieces a level wears: its own and every lower one. */
export const gearFor = (level) => GEAR.filter((piece) => piece.level <= tacoLevel({ level }));

/** Svg markup of a level's gear on one layer ("on" the taco or "beside" it), one t-gear group per piece. */
export const gearMarkup = (level, layer) =>
  gearFor(level)
    .filter((piece) => piece.layer === layer)
    .map((piece) => `<g class="t-gear t-gear-${piece.id}">${piece.svg}</g>`)
    .join("");
