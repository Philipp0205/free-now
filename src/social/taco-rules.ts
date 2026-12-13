// The one place for taco numbers. Only circle heat has levels; nothing here is per person.

// Circle heat: how lively a circle was lately. Everyone counts the same.
export const HEAT_WINDOW_DAYS = 14;
/** An item weighs 1 now and this much less per HEAT_WINDOW_DAYS of age, so 0.5 on the last day. */
export const HEAT_DECAY = 0.5;
export const HEAT_POINTS = { meetup: 10, arrived: 5, plan: 3, poll: 1, chat: 0.2, chatCap: 10 } as const;
/** People in (host included) for a meetup to count, and for its host to be praised. */
export const HEAT_MEETUP_MIN_PEOPLE = 2;
export const HEAT_PRAISE_MIN_PEOPLE = 3;

/** Heat levels. `at` is the heat score needed. Level 0 is the plain Tortilla. */
export const HEAT_LEVELS = [
  { name: "Tortilla", at: 0 },
  { name: "Mild", at: 5 },
  { name: "Medium", at: 15 },
  { name: "Spicy", at: 30 },
  { name: "Hot", at: 50 },
  { name: "Fuego", at: 80 },
  { name: "Volcán", at: 120 },
] as const;
