import { ARM, BACK_PATHS, FRONT_PATHS } from "./taco-shell.js";
import { stageFor, tacoLevel } from "./taco-joy.js";
import { flames, joyFace, joyVars, objectFace, particles } from "./taco-joy-art.js";

import { isDrawn, mascotById, objectArt } from "./mascots.js";

const paths = (list) => list.map(([fill, d]) => `<path fill="${fill}" d="${d}"/>`).join("");

/** The still art of a mascot at a level: the taco is drawn with its stage face, any other mascot is its object. */
function mascotBody(mascot, lvl) {
  if (!isDrawn(mascot)) return objectArt(mascot) + (lvl > 0 ? objectFace(mascot, stageFor(lvl).expression) : "");
  const face = `<g transform="translate(88 57) rotate(-28) scale(1.15)">${joyFace(stageFor(lvl).expression)}</g>`;
  return `<g transform="translate(6 16) scale(.88)">${paths(BACK_PATHS)}${paths(FRONT_PATHS)}${ARM}${face}</g>`;
}

/** A still svg string of a mascot (the taco by default) at a level: the stage colour, glow and effects, no mood classes, no motion, no outfits. */
export function stillTaco(level, size, mascotId = "taco") {
  const lvl = tacoLevel({ level });
  const mascot = mascotById(mascotId);
  const body = flames(lvl) + mascotBody(mascot, lvl) + particles(lvl);
  return `<svg class="taco-art taco-still" viewBox="0 0 124 124" width="${size}" height="${size}" overflow="visible" data-level="${level}" data-mascot="${mascot.id}" style="${joyVars(lvl, mascot)}">${body}</svg>`;
}
