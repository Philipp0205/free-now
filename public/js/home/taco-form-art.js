// Builds the svg of an evolution form from the data tables (taco-art-small.js, taco-art-big.js). No DOM here.
import { SMALL } from "./taco-art-small.js";
import { BIG } from "./taco-art-big.js";
import { fillLayer } from "./taco-fill-art.js";

const FORM_ART = { ...SMALL, ...BIG };
const STAR = "M0-7L2 -2 7 0 2 2 0 7-2 2-7 0-2-2Z";
const paths = (list) => list.map(([fill, d, cls]) => `<path${cls ? ` class="${cls}"` : ""} fill="${fill}" d="${d}"/>`).join("");

/** The face and hat anchors of a form (where the shared face and the outfit sit). */
export const formAnchors = (form) => ({ face: FORM_ART[form].face, hat: FORM_ART[form].hat });

/** The waving arm. Still pictures pass true to hold it at its resting angle (home rotates it by css). */
export function formArm(form, still = false) {
  const [x, y, w, h] = FORM_ART[form].arm;
  const rect = `<rect class="t-arm" x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2}" fill="#FFD54A" stroke="#FFAA00" stroke-width="1.5"/>`;
  return still ? `<g transform="rotate(50 ${x} ${y + h / 2})">${rect}</g>` : rect;
}

/** Everything of a form from behind to front: glow (home only), limbs, shell back, fillings, shell front, accessories. */
export function formLayers(form, level, glow = false) {
  const { glow: aura = "", behind = "", rear = "", tilt = "", band = null, back, front, over = "" } = FORM_ART[form];
  const lean = tilt ? ` transform="${tilt}"` : "";
  return (glow ? aura : "") + `<g class="t-deco-behind">${behind}</g><g class="t-lean"${lean}>${rear}` +
    `<g class="t-back">${paths(back)}</g>${fillLayer(level, band)}<g class="t-front">${paths(front)}</g>` +
    `<g class="t-deco">${over}</g></g>`;
}

/** The evolution flash: a soft glow ring and a ring of sparkles bursting out (CSS animates them). */
export function evolveBurst() {
  const sparks = Array.from({ length: 8 }, (_, i) => {
    const a = (i / 8) * Math.PI * 2;
    const style = `--dx:${Math.round(Math.cos(a) * 52)}px;--dy:${Math.round(Math.sin(a) * 52)}px`;
    return `<g transform="translate(62 70)"><path class="t-evolve-spark" style="${style}" d="${STAR}" fill="#fff6b0"/></g>`;
  }).join("");
  return `<g class="t-evolve"><circle class="t-evolve-glow" cx="62" cy="70" r="58" fill="none" stroke="#ffe680" stroke-width="6"/>${sparks}</g>`;
}
