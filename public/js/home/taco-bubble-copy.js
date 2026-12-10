// Copy for the taco speech bubble.
export const BUBBLE_COPY = {
  friendsFree: (n) => (n === 1 ? "1 friend is free now" : `${n} friends are free now`),
  plansComing: (n) => (n === 1 ? "1 plan coming up" : `${n} plans coming up`),
  nothingPlanned: "Nothing planned yet 👀",
  toNext: (n, name) => `${n} more ${n === 1 ? "event" : "events"} to ${name}`,
};
