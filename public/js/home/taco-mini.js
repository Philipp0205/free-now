import { BACK_PATHS, FRONT_PATHS, STAR } from "./taco-shell.js";

// A simplified Noto taco (see THIRD_PARTY.md): the shell, the inner shell, the filling and the greens, then the front flap.
const MINI_PATHS = [BACK_PATHS[1], BACK_PATHS[2], BACK_PATHS[3], BACK_PATHS[6], FRONT_PATHS[0]];
const MINI = MINI_PATHS.map(([fill, d]) => `<path fill="${fill}" d="${d}"/>`).join("");
const SAD_FACE =
  '<g transform="translate(66 76) rotate(-12)" fill="none" stroke="#4a2208" stroke-width="4.5" stroke-linecap="round">' +
  '<path d="M-20-6q7-10 14 0M6-6q7-10 14 0"/><path d="M-9 14q9-8 18 0"/></g>';
const TEAR = "M0-7C3.5-2 6 1.5 6 4.5a6 6 0 0 1-12 0C-6 1.5-3.5-2 0-7Z";

const svg = (body, viewBox) => `<svg viewBox="${viewBox}" aria-hidden="true" focusable="false">${body}</svg>`;

/** The mini taco as an svg string, for the happy burst. */
export function miniTaco() {
  return svg(MINI, "0 2 122 116");
}

/** The mini taco with a small sad face (two downturned arcs and a frown), tilted and drooped by the css. */
export function sadTaco() {
  return svg(`<g transform="rotate(14 62 62) translate(0 6) scale(1 .9)">${MINI}</g>${SAD_FACE}`, "0 2 122 116");
}

/** A four point sparkle. */
export function sparkle() {
  return svg(`<path fill="#fff6b0" d="${STAR}"/>`, "-8 -8 16 16");
}

/** A blue teardrop. */
export function teardrop() {
  return svg(`<path fill="#6cc7f0" d="${TEAR}"/>`, "-7 -8 14 18");
}
