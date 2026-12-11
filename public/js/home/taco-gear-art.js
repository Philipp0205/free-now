import { STAR } from "./taco-shell.js";

// Level gear art in the 124x124 mascot viewBox. The top right (hat anchor) and the right flap (face) stay free.
// layer "on" goes inside .t-body (breathes with the taco), "beside" sits in .t-fx after the body (outside it, so it does not breathe).
// Lime wedge held at the arm tip, tilted like the arm.
const LIME =
  '<g transform="translate(112 73) rotate(-30)"><path d="M-10-3a10 10 0 0 0 20 0z" fill="#3f9a2a"/>' +
  '<path d="M-7.2-3a7.2 7.2 0 0 0 14.4 0z" fill="#d4f27a"/><path d="M0-3v7M-4-3l2.6 6M4-3l-2.6 6" stroke="#fff" stroke-width="1" stroke-linecap="round" fill="none"/></g>';
// Neckerchief hung from the flap edge under the face: knot at the left end, two short tails, white dots.
const BANDANA =
  '<path d="M62 96Q84 92 104 78Q96 100 85 112Q72 106 62 96Z" fill="#d62828" stroke="#b01818" stroke-width="1.2" stroke-linejoin="round"/>' +
  '<path d="M60 97l-5 8M63 99l2 8" stroke="#d62828" stroke-width="3" stroke-linecap="round"/>' +
  '<circle cx="62" cy="96.5" r="3.8" fill="#b01818"/>' +
  '<path d="M78 98h.1M90 92h.1M85 104h.1M96 86h.1" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/>';
const MARACA = (x, y, turn, fill, delay) =>
  `<g transform="rotate(${turn} ${x} ${y + 14})"><g class="t-maracas" style="animation-delay:${delay}s"><path d="M${x} ${y + 6}v12" stroke="#8a5a2b" stroke-width="3" stroke-linecap="round"/>` +
  `<ellipse cx="${x}" cy="${y}" rx="6" ry="8" fill="${fill}"/><path d="M${x - 5} ${y - 2}q5 3 10 0" stroke="#fff" stroke-width="1.6" fill="none"/></g></g>`;
const MARACAS = MARACA(116, 89, 12, "#e8531f", 0) + MARACA(13, 80, -12, "#2e9bd6", 0.5);
const SAUCE =
  '<rect x="102" y="100" width="14" height="19" rx="4" fill="#d62828"/><rect x="105" y="94" width="8" height="8" rx="2" fill="#d62828"/>' +
  '<rect x="105" y="90" width="8" height="5" rx="1.5" fill="#333"/><rect x="104" y="105" width="10" height="10" rx="1.5" fill="#fff"/>' +
  '<path d="M109 106q3 3 1.6 6.6q-1.2 1.4-2.6 0q-2.4-3 1-6.6z" fill="#f26a1b"/>';
// Poncho hangs low on the left of the shell (x 14-62, y 92-120); stripes follow its slanted edges.
const STRIPES = ["#e8531f", "#2e9bd6", "#d62878", "#3f9a2a"]
  .map((fill, i) => `<path d="M${17 + i} ${100 + i * 4}h${44 - i * 2}v2.6h-${44 - i * 2}z" fill="${fill}"/>`).join("");
const PONCHO =
  `<path d="M14 96Q38 88 62 96L57 115L19 115Z" fill="#ffd23f"/>${STRIPES}` +
  '<path d="M21 115v5M27 115v5M33 115v5M39 115v5M45 115v5M51 115v5" stroke="#e8531f" stroke-width="1.6" stroke-linecap="round"/>';
const CHAIN =
  '<path d="M30 94Q46 108 62 94" stroke="#f2b52e" stroke-width="2.2" fill="none" stroke-linecap="round"/>' +
  '<circle cx="46" cy="105" r="4" fill="#f2b52e" stroke="#a87408" stroke-width="1"/>';
const GLINTS = [[62, 7, 0], [2, 46, 0.8], [121, 54, 1.6]]
  .map(([x, y, delay]) => `<g transform="translate(${x} ${y}) scale(.9)"><path class="t-glint" style="animation-delay:${delay}s" d="${STAR}" fill="#fff6b0"/></g>`).join("");
const PODIUM =
  '<rect x="22" y="117" width="64" height="12" rx="3" fill="#e0a21a"/><rect x="22" y="117" width="64" height="4" rx="2" fill="#ffd96b"/>' +
  '<text x="54" y="127.5" text-anchor="middle" font-size="9" font-weight="800" fill="#7a4d00">1</text>';

/** Every piece of gear: id, the level that unlocks it, where it is drawn and its svg. */
export const GEAR = [
  // Draw order: poncho first, then bandana and lime on top of it, chain after.
  { id: "poncho", level: 5, layer: "on", svg: PONCHO },
  { id: "bandana", level: 2, layer: "on", svg: BANDANA },
  { id: "lime", level: 1, layer: "on", svg: LIME },
  { id: "maracas", level: 3, layer: "on", svg: MARACAS },
  { id: "sauce", level: 4, layer: "beside", svg: SAUCE },
  { id: "chain", level: 6, layer: "on", svg: CHAIN },
  { id: "glints", level: 6, layer: "on", svg: GLINTS },
  { id: "podium", level: 6, layer: "beside", svg: PODIUM },
];
