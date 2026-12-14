import { STAR } from "./taco-shell.js";
import { stageFor } from "./taco-joy.js";

// Stage art in the 124x124 mascot viewBox: the face of each expression, and the effects around the taco. Pure, no DOM.
const INK = 'stroke="#4a2208" stroke-width="2.2" stroke-linecap="round" fill="none"';
const DOTS =
  '<g class="t-jeye"><ellipse cx="-9" cy="-7" rx="2.6" ry="3.6" fill="#1c0e04"/><ellipse cx="9" cy="-7" rx="2.6" ry="3.6" fill="#1c0e04"/></g>';
const HAPPY_EYES = `<path d="M-13-5q4-6 8 0M5-5q4-6 8 0" ${INK}/>`;
const STAR_EYES = `<path d="${STAR}" transform="translate(-9 -7) scale(.9)" fill="#ffd23f"/><path d="${STAR}" transform="translate(9 -7) scale(.9)" fill="#ffd23f"/>`;
const CHEEKS = '<ellipse cx="-17" cy="3" rx="4" ry="2.6" fill="#ff7d9f"/><ellipse cx="17" cy="3" rx="4" ry="2.6" fill="#ff7d9f"/>';
const OPEN = '<path d="M-9 2h18c0 7-4 11-9 11s-9-4-9-11z" fill="#5b2a10"/><path d="M-5.5 10.2q5.5-4.4 11 0q-2.6 3.4-5.5 3.4t-5.5-3.4z" fill="#ff7a9a"/>';
const mouth = (d) => `<path d="${d}" ${INK}/>`;

// Eyes, mouth and cheeks of each expression, on the same face spot as the old mood faces.
const FACES = {
  neutral: DOTS + mouth("M-4 7h8"),
  smile: DOTS + mouth("M-4 5q4 3 8 0"),
  grin: DOTS + mouth("M-8 3q8 9 16 0"),
  open: DOTS + OPEN,
  glad: CHEEKS + HAPPY_EYES + mouth("M-8 3q8 9 16 0"),
  beam: CHEEKS + HAPPY_EYES + OPEN,
  stars: CHEEKS + STAR_EYES + OPEN,
  sleepy: `<path d="M-13-6q4 5 8 0M5-6q4 5 8 0" ${INK}/>` + mouth("M-3 7q3 2 6 0"),
};

/** The face group of an expression, to put inside the taco's face group. */
export const joyFace = (expression) => `<g class="t-joy" data-expression="${expression}">${FACES[expression]}</g>`;

/** The stage face of a mascot at its face anchor {x, y, scale, rotate}. Only an animal has a `skin` patch (it hides its own eyes and mouth); an object's face is drawn straight on it, in its own `ink` when the default brown would not show. */
export function objectFace(mascot, expression) {
  const { x, y, scale, rotate, skin, ink } = mascot.face;
  const patch = skin && mascot.category === "friends" ? `<ellipse rx="22" ry="14" fill="${skin}"/>` : "";
  let face = joyFace(expression);
  if (ink) face = face.replaceAll("#4a2208", ink).replaceAll("#1c0e04", ink).replaceAll("#5b2a10", ink);
  return `<g class="t-oface" transform="translate(${x} ${y}) rotate(${rotate}) scale(${scale})">${patch}${face}</g>`;
}

/** The face of a non-taco mascot at a level: its stage face, or at stage 0 a calm sleepy face for objects (animals keep their own). */
export function mascotFace(mascot, level) {
  if (level > 0) return objectFace(mascot, stageFor(level).expression);
  return mascot.category === "friends" ? "" : objectFace(mascot, "sleepy");
}

/** Inline custom properties that carry a stage's colour, glow and motion to the CSS. An object mascot keeps its own hues (no orange shift). */
export function joyVars(level, mascot = null) {
  const s = stageFor(level);
  const object = mascot && mascot.id !== "taco";
  const [sat, hue] = object ? [Math.max(1, s.sat), 0] : [s.sat, s.hue];
  return `--joy-sat:${sat};--joy-hue:${hue}deg;--joy-glow:${s.glow};--joy-rgb:${s.rgb};--joy-bounce:${s.bounce};--joy-period:${s.period}s;`;
}

const SLOTS = {
  sparkles: [[10, 14], [34, 2], [2, 48], [56, 0], [4, 84]],
  hearts: [[20, 0], [3, 30], [2, 66], [8, 100]],
  confetti: [[44, 4], [70, 0], [12, 44], [3, 114], [2, 92], [20, 118]],
};
const HEART = "M0 5C-9-1-6-8 0-4C6-8 9-1 0 5Z";
const CONFETTI_COLORS = ["#ff4d8d", "#2e9bd6", "#ffd23f", "#4fc34a", "#a259ff", "#ff8a3d"];
const FLAME_COLORS = ["#ff7a1a", "#ff3d2e", "#ffc83d"];
const delay = (i) => `style="animation-delay:${(-0.45 * i).toFixed(2)}s"`;

const piece = ([x, y], i, cls, shape) => `<g transform="translate(${x} ${y})"><path class="${cls}" ${delay(i)} ${shape}/></g>`;
const sparkle = (slot, i) => piece(slot, i, "t-heat-spark", `d="${STAR}" fill="#fff6b0"`);
const heart = (slot, i) => piece(slot, i, "t-joy-heart", `d="${HEART}" fill="#ff5c8a"`);
const confetto = (slot, i) => piece(slot, i, "t-joy-confetti", `d="M-3-2h6v4h-6z" fill="${CONFETTI_COLORS[i % 6]}"`);

/** The sparkles, hearts and confetti of a level, floating around the taco. */
export function particles(level) {
  const s = stageFor(level);
  const pick = (kind, make) => SLOTS[kind].slice(0, s[kind]).map(make).join("");
  return `<g class="t-joy-fx">${pick("sparkles", sparkle)}${pick("hearts", heart)}${pick("confetti", confetto)}</g>`;
}

/** One flame pointing up from the edge of the taco; the group is turned around the centre by `deg`. */
const flame = (deg, i) =>
  `<g transform="translate(62 70) rotate(${deg}) translate(0 -49)"><path class="t-heat-flame" ${delay(i)} ` +
  `d="M-7 4Q-8 -7 0 -19Q8 -7 7 4Z" fill="${FLAME_COLORS[i % 3]}"/></g>`;

/** The flames behind the taco at the top two stages: empty below that. */
export function flames(level) {
  const n = stageFor(level).flames;
  const angles = Array.from({ length: n }, (_, i) => Math.round((i - (n - 1) / 2) * (140 / (n - 1))));
  return n ? `<g class="t-heat">${angles.map(flame).join("")}</g>` : "";
}
