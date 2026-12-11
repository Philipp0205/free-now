import { STAR } from "./taco-shell.js";

// Heat aura art in the 124x124 mascot viewBox: flames behind the taco and sparkles around it, only at heat 5 and 6. Pure, no DOM.
const CENTER = "62 70";
const FLAME_COLORS = ["#ff7a1a", "#ff3d2e", "#ffc83d"];
const FLAMES = { 5: [-70, -35, 0, 35, 70], 6: [-90, -60, -30, 0, 30, 60, 90] };
const SPARKS = { 5: [[-48, 6], [50, 56]], 6: [[-48, 6], [50, 56], [-90, 66], [14, 70]] };

/** One flame pointing up from the edge of the taco; the group is turned around the centre by `deg`. */
const flame = (deg, i) =>
  `<g transform="translate(${CENTER}) rotate(${deg}) translate(0 -49)"><path class="t-heat-flame" style="animation-delay:${(-0.37 * i).toFixed(2)}s" ` +
  `d="M-7 4Q-8 -7 0 -19Q8 -7 7 4Z" fill="${FLAME_COLORS[i % 3]}"/></g>`;

/** A twinkling star at an offset from the top-left corner of the viewBox. */
const spark = ([x, y], i) =>
  `<g transform="translate(${62 + x} ${y + 12}) scale(.9)"><path class="t-heat-spark" style="animation-delay:${(-0.6 * i).toFixed(1)}s" d="${STAR}" fill="#fff6b0"/></g>`;

/** The flames and sparkles of a heat level: empty below 5. */
export function heatAura(level) {
  if (!FLAMES[level]) return "";
  return `<g class="t-heat">${FLAMES[level].map(flame).join("")}${SPARKS[level].map(spark).join("")}</g>`;
}
