// Taco frame for an avatar: one inline SVG string (viewBox 0 0 100 100) drawn over the face. Pure, no DOM.
const SHELL = "#e6a93c";
const SHELL_EDGE = "#8a5a12";
const GOLD = "#ffd23f";

// Angles in degrees, 0 at the top and clockwise, per topping. Small has fewer, bigger marks.
const ANGLES = {
  small: { toast: [20, 130, 240], lettuce: [45, 225], tomato: [100, 280], cheese: [155, 335], salsa: [190, 10], jalapeno: [75], lime: [255] },
  large: {
    toast: [10, 35, 70, 95, 120, 145, 175, 200, 230, 255, 285, 310, 345],
    lettuce: [25, 85, 205, 265, 325], tomato: [50, 130, 220, 300], cheese: [65, 155, 245, 335],
    salsa: [105, 190, 275, 355], jalapeno: [40, 160, 295], lime: [235],
  },
};

const fmt = (n) => Math.round(n * 10) / 10;

/** One mark at an angle on the band: its svg markup comes from `shape(x, y, rotation)`. */
const at = (angles, radius, shape) => angles.map((deg) => {
  const rad = (deg * Math.PI) / 180;
  return shape(fmt(50 + radius * Math.sin(rad)), fmt(50 - radius * Math.cos(rad)), deg);
}).join("");

const turn = (x, y, deg) => `transform="rotate(${deg} ${x} ${y})"`;

function toppings(small, band) {
  const s = small ? 1.5 : 1;
  const shapes = {
    toast: (x, y) => `<circle cx="${x}" cy="${y}" r="${small ? 2.6 : 1.6}" fill="${SHELL_EDGE}"/>`,
    lettuce: (x, y, d) => `<ellipse cx="${x}" cy="${y}" rx="${5 * s}" ry="${2.6 * s}" fill="#5fb84a" stroke="#3d8a2e" stroke-width="0.8" ${turn(x, y, d + 90)}/>`,
    tomato: (x, y, d) => `<rect x="${fmt(x - 2.6 * s)}" y="${fmt(y - 2.6 * s)}" width="${5.2 * s}" height="${5.2 * s}" rx="1" fill="#e03c31" ${turn(x, y, d)}/>`,
    cheese: (x, y, d) => `<rect x="${fmt(x - 3 * s)}" y="${fmt(y - 2 * s)}" width="${6 * s}" height="${4 * s}" rx="0.8" fill="#ffd23f" stroke="#c98a22" stroke-width="0.6" ${turn(x, y, d)}/>`,
    salsa: (x, y, d) => `<circle cx="${x}" cy="${y}" r="${2.6 * s}" fill="#ff6a2b"/><path d="M${fmt(x - 1.6 * s)} ${y}L${x} ${fmt(y + 6 * s)}L${fmt(x + 1.6 * s)} ${y}Z" fill="#ff6a2b" ${turn(x, y, d)}/>`,
    jalapeno: (x, y) => `<circle cx="${x}" cy="${y}" r="${3.4 * s}" fill="#8bc34a" stroke="#558b2f" stroke-width="1"/><circle cx="${x}" cy="${y}" r="${1.2 * s}" fill="#e8f5c8"/>`,
    lime: (x, y, d) => `<path d="M${fmt(x - 4.5 * s)} ${y}A${4.5 * s} ${4.5 * s} 0 0 0 ${fmt(x + 4.5 * s)} ${y}Z" fill="#8bc34a" stroke="#558b2f" stroke-width="0.8" ${turn(x, y, d + 180)}/>`,
  };
  return Object.entries(shapes).map(([name, shape]) => ({ name, shape, angles: band[name] }));
}

/** The level at which each topping appears; every level keeps those below it. Level 0 is the plain toasted edge. */
const FROM = { toast: 0, lettuce: 1, tomato: 2, cheese: 3, salsa: 4, jalapeno: 5, lime: 5 };

function curls(level, small) {
  if (level < 5) return "";
  const out = level >= 6 ? 7 : 3.5;
  const width = small ? 6 : 4.5;
  const side = (x0, x1) => `<path d="M${x0} 28Q${x1} 50 ${x0} 72" fill="none" stroke="${SHELL}" stroke-width="${width}" stroke-linecap="round"/>`;
  return `<g class="taco-frame-curl">${side(5, 5 - out)}${side(95, 95 + out)}</g>`;
}

function extras(level, small) {
  if (level < 6) return "";
  const rim = `<circle class="taco-frame-gold" cx="50" cy="50" r="${small ? 48.6 : 49.2}" fill="none" stroke="${GOLD}" stroke-width="${small ? 2.8 : 1.8}"/>`;
  const steam = `<path class="taco-frame-steam" d="M50 -1Q44 -6 50 -11T50 -21" fill="none" stroke="#c9a15a" stroke-opacity="0.9" stroke-width="${small ? 3 : 2}" stroke-linecap="round"/>`;
  return rim + steam;
}

/** The frame as an SVG string. `size` is the avatar size in px: under 48 gets the small variant. */
export function tacoFrame(level, size) {
  const n = Math.max(0, Math.min(6, Number.isFinite(level) ? Math.floor(level) : 0));
  const variant = size < 48 ? "small" : "large";
  const small = variant === "small";
  const width = small ? 12 : 9;
  const radius = 50 - width / 2;
  const band = ANGLES[variant];
  const groups = toppings(small, band).filter((t) => FROM[t.name] <= n);
  const marks = groups.map((t) => `<g class="taco-frame-${t.name}">${at(t.angles, radius, t.shape)}</g>`).join("");
  const edge = small ? "" : `<circle cx="50" cy="50" r="${50 - 0.4}" fill="none" stroke="${SHELL_EDGE}" stroke-width="0.8" opacity="0.7"/>`;
  return `<svg class="taco-frame" viewBox="0 0 100 100" width="${size}" height="${size}" aria-hidden="true" focusable="false" data-frame="${variant}" data-level="${n}">`
    + `<circle class="taco-frame-band" cx="50" cy="50" r="${radius}" fill="none" stroke="${SHELL}" stroke-width="${width}"/>${edge}${marks}${curls(n, small)}${extras(n, small)}</svg>`;
}
