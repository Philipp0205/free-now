import { TACO_COPY } from "./taco-copy.js";

const NS = "http://www.w3.org/2000/svg";

/** Builds an SVG node with attributes and children. */
function svgEl(tag, attrs = {}, children = []) {
  const node = document.createElementNS(NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  for (const child of children) node.append(child);
  return node;
}

// A fixed palette that reads on both dark and light backgrounds.
const SHELL = "#e6a93c";
const SHELL_BACK = "#c98a22";
const SHELL_EDGE = "#8a5a12";

const dots = (points, r, fill) => points.map(([cx, cy]) => svgEl("circle", { cx, cy, r, fill }));
const squares = (points, size, fill) => points.map(([x, y]) => svgEl("rect", { x, y, width: size, height: size, rx: 1, fill }));
const leaf = (x, y, rot) => svgEl("ellipse", { cx: x, cy: y, rx: 9, ry: 5, fill: "#5fb84a", stroke: "#3d8a2e", "stroke-width": 1, transform: `rotate(${rot} ${x} ${y})` });
const shred = (x, y, rot) => svgEl("rect", { x, y, width: 9, height: 3, rx: 1.5, fill: "#ffd23f", transform: `rotate(${rot} ${x + 4} ${y + 1})` });

// One layer per level above 0, in order. Each shows when the level reaches its number.
const LAYERS = [
  () => dots([[30, 38], [42, 41], [54, 37], [66, 41], [78, 37], [90, 40], [48, 34], [72, 33]], 4.5, "#7a4a2b"),
  () => [leaf(34, 33, -20), leaf(52, 30, 10), leaf(70, 30, -10), leaf(88, 33, 20)],
  () => [shred(36, 26, -15), shred(52, 24, 10), shred(68, 25, -8), shred(80, 27, 20), shred(60, 30, 0)],
  () => squares([[40, 28], [56, 27], [72, 29], [84, 32], [47, 22], [64, 21]], 6, "#e03c31"),
  () => [svgEl("path", { d: "M26 26 Q40 14 54 24 T82 22 T98 28", fill: "none", stroke: "#ff6a2b", "stroke-width": 3.5, "stroke-linecap": "round" })],
  () => [svgEl("path", { d: "M44 22 Q50 8 64 12 Q78 8 80 22 Q70 28 60 24 Q50 28 44 22Z", fill: "#8bc34a", stroke: "#558b2f", "stroke-width": 1.2 })],
];

/** The small level badge of a chat level line: the taco at that level. One place to change its look later. */
export function tacoLevelBadge(level, name) {
  return tacoArt({ level, name }, 36);
}

/** An inline taco: a plain shell at level 0, one more ingredient per level up to guac at level 6. */
export function tacoArt(taco, size = 120) {
  const level = Math.max(0, Math.min(LAYERS.length, taco?.level ?? 0));
  const layers = LAYERS.slice(0, level).map((make, index) => svgEl("g", { class: "taco-layer", "data-layer": index + 1 }, make()));
  return svgEl("svg", {
    class: "taco-art",
    viewBox: "0 0 120 84",
    width: size,
    height: Math.round((size * 84) / 120),
    role: "img",
    "aria-label": TACO_COPY.artLabel(level, taco?.name ?? ""),
    "data-level": level,
  }, [
    svgEl("path", { d: "M10 24 A50 56 0 0 0 110 24 Z", fill: SHELL_BACK, stroke: SHELL_EDGE, "stroke-width": 1.5, "stroke-linejoin": "round" }),
    svgEl("g", { transform: "translate(0 8)" }, layers),
    svgEl("path", { d: "M10 50 A50 30 0 0 0 110 50 Z", fill: SHELL, stroke: SHELL_EDGE, "stroke-width": 1.5, "stroke-linejoin": "round" }),
    svgEl("path", { d: "M26 60 Q60 74 94 60", fill: "none", stroke: "#f6cf7a", "stroke-width": 2, "stroke-linecap": "round", opacity: 0.7 }),
  ]);
}
