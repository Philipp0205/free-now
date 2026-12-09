/** How long the taco reaction plays, and when the overlay is removed even if animationend never comes. */
export const TACO_MS = 900;
export const TACO_FALLBACK_MS = 1200;

/** "happy" for turning I'm in on, "sad" for Can't make it. Anything else plays nothing. */
export function tacoKind(reply) {
  if (reply === "in") return "happy";
  if (reply === "declined") return "sad";
  return null;
}

const polar = (deg, radius) => [Math.round(Math.cos((deg * Math.PI) / 180) * radius), Math.round(Math.sin((deg * Math.PI) / 180) * radius)];

// Tacos fan out upward and sideways, sparkles fill the gaps. Each is [angle in degrees, distance, spin, size, delay in ms].
const TACOS = [[-160, 52, -40, 22, 0], [-120, 58, -15, 24, 30], [-90, 64, 10, 26, 0], [-55, 58, 25, 20, 60], [-20, 52, 45, 22, 20]];
const SPARKS = [[-140, 62, 90, 12, 40], [-105, 70, -90, 14, 80], [-70, 68, 60, 12, 50], [-35, 62, -60, 14, 100]];

const make = (type) => ([angle, radius, rot, size, delay]) => {
  const [dx, dy] = polar(angle, radius);
  return { type, dx, dy, rot, size, delay };
};

/** The particles for a reaction kind: happy is 5 tacos and 4 sparkles, sad is one drooping taco and one tear. */
export function tacoParticles(kind) {
  if (kind === "happy") return [...TACOS.map(make("taco")), ...SPARKS.map(make("spark"))];
  if (kind === "sad") {
    return [
      { type: "sad", dx: 0, dy: 24, rot: 24, size: 40, delay: 0 },
      { type: "tear", dx: 9, dy: 42, rot: 0, size: 12, delay: 200 },
    ];
  }
  return [];
}
