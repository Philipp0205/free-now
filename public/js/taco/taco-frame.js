// Level ring for an avatar: one inline SVG string (viewBox 0 0 100 100) drawn over the face. Pure, no DOM.
// Heat levels: 0 none, 1 dotted lime, 2 double yellow, 3 orange glow, 4 red-orange sheen, 5 flame, 6 gold lava.
const LIME = "#a6e22e";
const YELLOW = "#ffc83d";
const ORANGE = "#ff7a1a";
const GOLD = "#ffd23f";
const FLAME = ["#ff2d2d", "#ff7a1a", "#ffd23f"];

const fmt = (n) => Math.round(n * 10) / 10;

/** A ring stroke: a circle with no fill. `extra` adds attributes. */
const ring = (cls, r, width, stroke, extra = "") =>
  `<circle class="${cls}" cx="50" cy="50" r="${fmt(r)}" fill="none" stroke="${stroke}" stroke-width="${fmt(width)}" ${extra}/>`;

/** A short light arc that CSS rotates around the ring (parked at a fixed angle when still). */
const sheen = (cls, r, width) => ring(`taco-frame-sheen ${cls}`.trim(), r, width, "#fff4d6", 'pathLength="100" stroke-dasharray="14 86" stroke-linecap="round" stroke-opacity="0.9"');

/** Coloured arcs that tile the full circle, one per colour in `colors`. */
function segments(cls, r, width, colors) {
  const n = colors.length;
  const arcs = colors.map((c, i) => ring("", r, width, c, `pathLength="${n}" stroke-dasharray="1 ${n - 1}" stroke-dashoffset="${-i}"`).replace('class="" ', ""));
  return `<g class="${cls}">${arcs.join("")}</g>`;
}

const mix = (a, b, t) => {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return `#${pa.map((v, i) => Math.round(v + (pb[i] - v) * t).toString(16).padStart(2, "0")).join("")}`;
};

/** Red to orange and back, so the segments make a seamless gradient ring. */
const heat = () => [0, 0.25, 0.5, 0.75, 1, 0.75, 0.5, 0.25].map((t) => mix("#ff1f3d", "#ff8a1a", t));

/** A flame tip pointing outward at `deg`, with its base inside the ring. */
function tip(deg, h, half, color, delay) {
  const d = `M${50 - half} 3Q${50 - half / 2} ${fmt(-h / 3)} 50 ${-h}Q${50 + half / 2} ${fmt(-h / 3)} ${50 + half} 3Z`;
  return `<g transform="rotate(${deg} 50 50)"><path class="taco-frame-flicker" d="${d}" fill="${color}" style="animation-delay:${delay}s"/></g>`;
}

function tips(small) {
  const n = small ? 4 : 10;
  const out = Array.from({ length: n }, (_, i) => tip(fmt((360 / n) * i + (small ? 45 : 18)), small ? 8 : 10, small ? 5 : 3.4, FLAME[(i + 1) % 3], fmt(-0.37 * i)));
  return `<g class="taco-frame-tips">${out.join("")}</g>`;
}

/** A 4-pointed star centred at an angle on the radius `r`. */
function star(deg, r, s, delay) {
  const rad = (deg * Math.PI) / 180;
  const x = fmt(50 + r * Math.sin(rad));
  const y = fmt(50 - r * Math.cos(rad));
  const k = fmt(s * 0.25);
  const pts = [[0, -s], [k, -k], [s, 0], [k, k], [0, s], [-k, k], [-s, 0], [-k, -k]].map(([dx, dy]) => `${fmt(x + dx)} ${fmt(y + dy)}`);
  return `<path class="taco-frame-spark" d="M${pts.join("L")}Z" fill="#ffe066" stroke="#ff8a00" stroke-width="0.6" style="animation-delay:${delay}s"/>`;
}

function sparkles(small) {
  const list = small ? [[0, 3.2], [180, 3.2]] : [[0, 7], [90, 5.5], [180, 7], [270, 5.5]];
  return `<g class="taco-frame-orbit">${list.map(([deg, s], i) => star(deg, 54, s, fmt(-0.6 * i))).join("")}</g>`;
}

const glow = (r, width, color, pulse) => ring(`taco-frame-glow${pulse ? " taco-frame-pulse" : ""}`, r, width, color, 'stroke-opacity="0.75"');

/** The marks for one level; `u` thickens strokes on the small variant. */
function marks(level, small) {
  const u = small ? 1.3 : 1;
  const r = (w) => 50 - w / 2;
  if (level === 1) return ring("taco-frame-ring", r(4 * u), 4 * u, LIME, `pathLength="${small ? 20 : 36}" stroke-dasharray="0.01 0.99" stroke-linecap="round"`);
  if (level === 2) {
    const w = 2.4 * u;
    const inner = r(w) - w - 2.2 * u;
    return ring("taco-frame-ring", r(w), w, YELLOW) + ring("taco-frame-ring", inner, w, YELLOW) + ring("taco-frame-hi", inner, 0.7, "#fff0b8");
  }
  if (level === 3) {
    const w = 6 * u;
    return glow(r(w), w + 3, ORANGE, false) + ring("taco-frame-ring", r(w), w, ORANGE) + ring("taco-frame-hi", r(w) - w * 0.25, 1, "#ffc58a");
  }
  if (level === 4) {
    const w = 5.5 * u;
    return glow(r(w), w + 3, "#ff2d3d", true) + segments("taco-frame-ring", r(w), w, heat()) + sheen("", r(w) - w * 0.2, 1.6);
  }
  if (level === 5) {
    const w = 5 * u;
    return segments("taco-frame-flame", r(w), w, [...FLAME, ...FLAME]) + sheen("taco-frame-rev", r(w) - w * 0.2, 1.4) + tips(small);
  }
  const w = 5 * u;
  const rim = ring("taco-frame-lava taco-frame-pulse", r(w) + w / 2 - 0.8, 1.6, "#ff6a00");
  return glow(r(w), w + 3, "#ff8a00", true) + ring("taco-frame-ring", r(w), w, GOLD) + rim
    + ring("taco-frame-hi", r(w) - w * 0.2, 1, "#fffbe0") + sheen("taco-frame-fast", r(w), 2) + sparkles(small);
}

/** The frame as an SVG string. `size` is the avatar size in px: under 48 gets the small variant. */
export function tacoFrame(level, size) {
  const n = Math.max(0, Math.min(6, Number.isFinite(level) ? Math.floor(level) : 0));
  const variant = size < 48 ? "small" : "large";
  const body = n === 0 ? "" : marks(n, variant === "small");
  return `<svg class="taco-frame" viewBox="0 0 100 100" width="${size}" height="${size}" aria-hidden="true" focusable="false" data-frame="${variant}" data-level="${n}">${body}</svg>`;
}
