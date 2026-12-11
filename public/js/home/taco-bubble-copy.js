// Copy for the taco speech bubble.
export const BUBBLE_COPY = {
  friendsFree: (n) => (n === 1 ? "1 friend is free now" : `${n} friends are free now`),
  plansComing: (n) => (n === 1 ? "1 plan coming up" : `${n} plans coming up`),
  nothingPlanned: "Nothing planned yet 👀",
  toNext: (n, name) => `${n} more ${n === 1 ? "point" : "points"} to ${name}`,
  // A line taught to Sponti, with who taught it.
  taught: (text, author) => `${text} \u2013 ${author}`,
  removeLine: "Remove this line",
  // One line per mood reason (see moodReason in mascot-mood.js).
  mood: {
    today: "You've got plans today, I'm excited!",
    joined: "Someone just joined your plan, I'm excited!",
    late: "It's late, I'm sleepy 😴",
    maybe: "You said maybe today, let's see",
    quiet: "Quiet day, I'm hungry for plans",
    sad: "A plan fell through, I'm a bit sad",
  },
};
