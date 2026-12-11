import { ARM, BACK_PATHS, FRONT_PATHS } from "./taco-shell.js";
import { gearMarkup } from "./taco-gear.js";

const paths = (list) => list.map(([fill, d]) => `<path fill="${fill}" d="${d}"/>`).join("");
// Dot eyes and a smile on the same face spot as the home mascot.
const FACE =
  '<g transform="translate(88 57) rotate(-28) scale(1.15)"><ellipse cx="-9" cy="-7" rx="2.6" ry="3.6" fill="#1c0e04"/><ellipse cx="9" cy="-7" rx="2.6" ry="3.6" fill="#1c0e04"/>' +
  '<path d="M-5 5q5 4 10 0" stroke="#4a2208" stroke-width="2.2" stroke-linecap="round" fill="none"/></g>';

/** A still svg string of the taco with a level's gear: dot eyes and a smile, no mood classes, no motion, no outfits. */
export function stillTaco(level, size) {
  const taco = `<g transform="translate(6 16) scale(.88)">${paths(BACK_PATHS)}${paths(FRONT_PATHS)}${ARM}${FACE}</g>`;
  const body = taco + gearMarkup(level, "on") + gearMarkup(level, "beside");
  return `<svg class="taco-art taco-still" viewBox="0 0 124 124" width="${size}" height="${size}" overflow="visible" data-level="${level}">${body}</svg>`;
}
