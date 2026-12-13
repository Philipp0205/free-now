import { ARM, BACK_PATHS, FRONT_PATHS } from "./taco-shell.js";
import { stageFor, tacoLevel } from "./taco-joy.js";
import { flames, joyFace, joyVars, particles } from "./taco-joy-art.js";

const paths = (list) => list.map(([fill, d]) => `<path fill="${fill}" d="${d}"/>`).join("");

/** A still svg string of the taco at a level: the stage face, colour, glow and effects, no mood classes, no motion, no outfits. */
export function stillTaco(level, size) {
  const lvl = tacoLevel({ level });
  const face = `<g transform="translate(88 57) rotate(-28) scale(1.15)">${joyFace(stageFor(lvl).expression)}</g>`;
  const taco = `<g transform="translate(6 16) scale(.88)">${paths(BACK_PATHS)}${paths(FRONT_PATHS)}${ARM}${face}</g>`;
  const body = flames(lvl) + taco + particles(lvl);
  return `<svg class="taco-art taco-still" viewBox="0 0 124 124" width="${size}" height="${size}" overflow="visible" data-level="${level}" style="${joyVars(lvl)}">${body}</svg>`;
}
