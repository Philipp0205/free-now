/** All user-facing taco words. Level names come from the server. */
export const TACO_COPY = {
  title: "Your taco",
  maxedLine: "Your taco is fully loaded. Nice.",
  points: (n) => (n === 1 ? "1 point" : `${n} points`),
  toNext: (more, name) => `${more} more ${more === 1 ? "event" : "events"} to ${name}`,
  levelUp: (name) => `Level up! Your taco got ${name}`,
  artLabel: (level, name) => `Taco level ${level}: ${name}`,
  progressLabel: "Progress to the next taco level",
  badge: (level) => `Lv ${level}`,
};
