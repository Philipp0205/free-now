import { STAR } from "./taco-shell.js";

// Level gear art in the 124x124 mascot viewBox. The top right (hat anchor) and the right flap (face) stay free.
// layer "on" goes inside .t-body (breathes with the taco), "beside" sits in .t-fx after the body (outside it, so it does not breathe).
const LIME =
  '<g transform="translate(-4 0) rotate(-20 88 90)"><path d="M78 88a10 10 0 0 0 20 0z" fill="#3f9a2a"/>' +
  '<path d="M81.5 88a6.5 6.5 0 0 0 13 0z" fill="#d4f27a"/><path d="M88 88v6M84.5 88l2.5 4M91.5 88l-2.5 4" stroke="#3f9a2a" stroke-width="1" fill="none"/></g>';
const BANDANA =
  '<path d="M40 89Q56 83 72 87L56 104Z" fill="#d62828"/><path d="M48 89l2 0M58 90l2 0M54 96l2 0" stroke="#fff" stroke-width="2" stroke-linecap="round"/>' +
  '<circle cx="56" cy="104" r="4.5" fill="#b01818"/><path d="M54 106l-4 6M58 106l4 6" stroke="#d62828" stroke-width="3" stroke-linecap="round"/>';
const MARACA = (x, y, turn, fill, delay) =>
  `<g transform="rotate(${turn} ${x} ${y + 14})"><g class="t-maracas" style="animation-delay:${delay}s"><path d="M${x} ${y + 6}v12" stroke="#8a5a2b" stroke-width="3" stroke-linecap="round"/>` +
  `<ellipse cx="${x}" cy="${y}" rx="6" ry="8" fill="${fill}"/><path d="M${x - 5} ${y - 2}q5 3 10 0" stroke="#fff" stroke-width="1.6" fill="none"/></g></g>`;
const MARACAS = MARACA(110, 80, 10, "#e8531f", 0) + MARACA(13, 80, -12, "#2e9bd6", 0.5);
const SAUCE =
  '<rect x="102" y="100" width="14" height="19" rx="4" fill="#d62828"/><rect x="105" y="94" width="8" height="8" rx="2" fill="#d62828"/>' +
  '<rect x="105" y="90" width="8" height="5" rx="1.5" fill="#333"/><rect x="104" y="105" width="10" height="10" rx="1.5" fill="#fff"/>' +
  '<path d="M109 106q3 3 1.6 6.6q-1.2 1.4-2.6 0q-2.4-3 1-6.6z" fill="#f26a1b"/>';
const STRIPES = ["#e8531f", "#ffd23f", "#2e9bd6", "#d62878", "#3f9a2a"]
  .map((fill, i) => `<path d="M${20 + i * 2} ${96 + i * 4}h${46 - i * 4}v4h-${46 - i * 4}z" fill="${fill}"/>`).join("");
const PONCHO =
  `<path d="M18 92Q44 80 68 92L62 114L24 114Z" fill="#ffd23f"/>${STRIPES}` +
  '<path d="M24 114v4M30 114v4M36 114v4M42 114v4M48 114v4M54 114v4M60 114v4" stroke="#e8531f" stroke-width="1.6" stroke-linecap="round"/>';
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
  { id: "lime", level: 1, layer: "on", svg: LIME },
  { id: "bandana", level: 2, layer: "on", svg: BANDANA },
  { id: "maracas", level: 3, layer: "on", svg: MARACAS },
  { id: "sauce", level: 4, layer: "beside", svg: SAUCE },
  { id: "poncho", level: 5, layer: "on", svg: PONCHO },
  { id: "chain", level: 6, layer: "on", svg: CHAIN },
  { id: "glints", level: 6, layer: "on", svg: GLINTS },
  { id: "podium", level: 6, layer: "beside", svg: PODIUM },
];
