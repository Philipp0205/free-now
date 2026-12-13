/** All user-facing taco words. Stage names come from the server. */
export const TACO_COPY = {
  title: "Circle taco",
  artLabel: (level, name, mascot = "Taco") => `${mascot} level ${level}: ${name}`,
  sheetTitle: (label) => `The circle ${label.toLowerCase()} stages`,
  sheetIntro: (label) => `Your circle's ${label.toLowerCase()} goes through these stages as your circle gets up to more together.`,
  currentTag: "Your circle is here",
  done: "Done",
  // The circle taco on the Now screen: what feeds its heat. Numbers come from heat.rules on the server.
  circleHeading: "How the circle taco works",
  circleIntro: "The taco on the Now screen belongs to your whole circle. The more your circle gets up to, the hotter and fancier it gets.",
  circleFeeds: ({ meetup, plan, poll }) => `Meetups that happened feed it most (${meetup}), then new plans (${plan}), poll answers (${poll}) and a little chat.`,
  circleNames: (names) => `Its heat goes ${names.join(", ")}.`,
  circleCools: (days) => `It cools gently when it's quiet (the last ${days} days count) and everyone counts the same. Tap and hold it to hear more.`,
};
