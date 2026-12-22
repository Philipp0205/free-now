// Copy for the taco speech bubble.
export const BUBBLE_COPY = {
  weekdays: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
  friendsFree: (n) => (n === 1 ? "1 friend is free now" : `${n} friends are free now`),
  plansComing: (n) => (n === 1 ? "1 plan coming up" : `${n} plans coming up`),
  nothingPlanned: "Nothing planned yet 👀",
  // A line taught to Sponti, with who taught it.
  taught: (text, author) => `${text} \u2013 ${author}`,
  removeLine: "Remove this line",
  // Circle heat lines: about the circle, never a person (except the host praised for a good meetup).
  sizzling: (n) => `${n} plans this week, I'm sizzling 🔥`,
  coldSince: (weekday) => `Nobody's been out since ${weekday}… a bit cold here`,
  coldQuiet: "It's been quiet lately, getting a bit cold here",
  nextMeetup: (name) => `One more meetup this week and I'm ${name}`,
  nextMeetups: (name) => `A couple more meetups and I'm ${name}`,
  praise: (name, weekday) => `${name} got everyone out on ${weekday}`,
  // The taco explains circle heat in its own words.
  explainers: [
    "Meetups that happen make me happy and level me up",
    "Plans keep me warm, showing up makes me glow",
    "Everyone counts the same for me",
    "I cool off when it's quiet, no grudges",
    "Poll answers are snacks, meetups are a feast",
  ],
  hungry: "I'm getting hungry, a meetup would fill me up",
  // Reactions to the circle feeding it.
  fedMeetup: (weekday) => `Fed and happy after ${weekday} 🌮`,
  fedPlan: "A new plan! Yum",
  fedPoll: "Poll answers! Yum",
  tummyLabel: "Taco tummy",
  tacoLevel: (level) => `Lvl ${level}`,
  // One line per mood reason (see moodReason in mascot-mood.js).
  mood: {
    today: "You've got plans today, I'm excited!",
    joined: "Someone just joined your plan, I'm excited!",
    late: "It's late, I'm sleepy 😴",
    maybe: "You said maybe today, let's see",
    quiet: "Quiet day, I'm hungry for plans",
    cosy: "Cosy and quiet here, I'm having a little nap 😴",
    sad: "A plan fell through, I'm a bit sad",
  },
};
