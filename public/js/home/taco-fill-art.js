// Fillings by level, one more per level (meat, lettuce, cheese, tomato, salsa, guac), placed in a band each form defines.
const r1 = (n) => Math.round(n * 10) / 10;

// Points are [across -1..1, up 0..1, size]. Shapes: c circle, e leaf, r cheese bit, d salsa drop.
const FILLINGS = [
  { name: "meat", fill: "#7a4a2b", shape: "c", pts: [[-0.8, 0.1, 1], [-0.5, 0.35, 1], [-0.2, 0.1, 1.1], [0.15, 0.4, 1], [0.45, 0.12, 1.1], [0.75, 0.35, 1], [0, 0.7, 0.9]] },
  { name: "lettuce", fill: "#7cb342", shape: "e", pts: [[-0.85, 0.3, 1], [-0.4, 0.6, 1], [0, 0.45, 1.1], [0.4, 0.65, 1], [0.85, 0.35, 1]] },
  { name: "cheese", fill: "#ffca28", shape: "r", pts: [[-0.6, 0.55, 1], [-0.15, 0.8, 1], [0.3, 0.55, 1], [0.7, 0.7, 1], [0, 0.3, 1]] },
  { name: "tomato", fill: "#e53935", shape: "c", pts: [[-0.7, 0.75, 1], [-0.3, 0.5, 0.9], [0.2, 0.9, 1], [0.6, 0.45, 0.9]] },
  { name: "salsa", fill: "#ff6a2b", shape: "d", pts: [[-0.55, 0.85, 1], [-0.05, 0.65, 1], [0.4, 0.95, 1], [0.8, 0.7, 1]] },
  { name: "guac", fill: "#9ccc65", shape: "c", pts: [[-0.45, 1, 1.3], [0.1, 1, 1.4], [0.55, 0.95, 1.2]] },
];

const SHAPES = {
  c: (x, y, k, u, fill) => `<circle cx="${x}" cy="${y}" r="${r1(3.6 * k)}" fill="${fill}"/>`,
  e: (x, y, k, u, fill) => `<ellipse cx="${x}" cy="${y}" rx="${r1(5.6 * k)}" ry="${r1(2.8 * k)}" fill="${fill}" transform="rotate(${r1(u * 35)} ${x} ${y})"/>`,
  r: (x, y, k, u, fill) => `<rect x="${r1(x - 3 * k)}" y="${r1(y - 2 * k)}" width="${r1(6 * k)}" height="${r1(4 * k)}" rx="1" fill="${fill}" transform="rotate(${r1(u * 25)} ${x} ${y})"/>`,
  d: (x, y, k, u, fill) => `<ellipse cx="${x}" cy="${y}" rx="${r1(2.4 * k)}" ry="${r1(4 * k)}" fill="${fill}"/>`,
};

/** The fillings group for a level 0..6 in a band { x, y, w, h, r } (centre x, base y, width, height, size). No band or level 0: nothing. */
export function fillLayer(level, band) {
  if (!band || level < 1) return "";
  const groups = FILLINGS.slice(0, level).map(({ name, fill, shape, pts }) => {
    const bits = pts.map(([u, v, k]) => SHAPES[shape](r1(band.x + (u * band.w) / 2), r1(band.y - v * band.h), k * band.r, u, fill));
    return `<g class="t-fill t-fill-${name}">${bits.join("")}</g>`;
  });
  return `<g class="t-fills">${groups.join("")}</g>`;
}
