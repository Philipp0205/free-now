// Pure rules for the circle taco stages 0..6 (Tortilla to Volcán): how happy it looks at each one. No DOM here.
export const MAX_LEVEL = 6;

/** A heat or taco level from an object with `level`, clamped to 0..6 (anything else is 0). */
export function tacoLevel(taco) {
  const level = Math.floor(Number(taco?.level));
  return level >= 1 ? Math.min(level, MAX_LEVEL) : 0;
}

// One row per level, every number grows with the level.
// expression: the face (see taco-joy-art.js). sat and hue: shell colour (saturate factor, hue-rotate degrees toward orange).
// glow: soft glow radius in px, rgb: its colour. bounce: idle bounce height in px, period: seconds per bounce (shorter is livelier).
// sparkles, hearts, confetti, flames: how many of each effect float around the taco.
export const JOY = [
  { expression: "neutral", sat: 0.45, hue: 0, glow: 6, rgb: "255,255,255", bounce: 0.5, period: 3.5, sparkles: 0, hearts: 0, confetti: 0, flames: 0 },
  { expression: "smile", sat: 0.7, hue: -3, glow: 10, rgb: "255,190,150", bounce: 1, period: 3, sparkles: 2, hearts: 0, confetti: 0, flames: 0 },
  { expression: "grin", sat: 0.95, hue: -6, glow: 15, rgb: "255,160,110", bounce: 2, period: 2.5, sparkles: 3, hearts: 0, confetti: 0, flames: 0 },
  { expression: "open", sat: 1.15, hue: -9, glow: 20, rgb: "255,130,70", bounce: 3, period: 2.1, sparkles: 3, hearts: 2, confetti: 0, flames: 0 },
  { expression: "glad", sat: 1.3, hue: -12, glow: 26, rgb: "255,110,60", bounce: 4.5, period: 1.8, sparkles: 3, hearts: 3, confetti: 2, flames: 0 },
  { expression: "beam", sat: 1.45, hue: -15, glow: 32, rgb: "255,90,40", bounce: 6, period: 1.5, sparkles: 4, hearts: 3, confetti: 4, flames: 5 },
  { expression: "stars", sat: 1.6, hue: -18, glow: 40, rgb: "255,70,50", bounce: 8, period: 1.2, sparkles: 5, hearts: 4, confetti: 6, flames: 7 },
];

/** The stage row of a level (clamped like tacoLevel). */
export const stageFor = (level) => JOY[tacoLevel({ level })];

/** How many effects a stage shows in all. */
export const effectCount = (stage) => stage.sparkles + stage.hearts + stage.confetti + stage.flames;
