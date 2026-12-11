// The one place for taco numbers. Levels follow points earned in the last WINDOW_DAYS days.
export const WINDOW_DAYS = 60;
export const JOIN_POINTS = 1;
export const HOST_POINTS = 3;
export const HOST_BONUS_PER_GUEST = 1;
export const HOST_BONUS_CAP = 5;
export const EXPIRING_SOON_DAYS = 7;

/** Taco levels. `at` is the points needed. Level 0 is the plain Tortilla. */
export const LEVELS = [
  { name: "Tortilla", at: 0 },
  { name: "Mild", at: 3 },
  { name: "Medium", at: 8 },
  { name: "Spicy", at: 15 },
  { name: "Hot", at: 30 },
  { name: "Fuego", at: 60 },
  { name: "Volcán", at: 120 },
] as const;

// Circle heat: how lively a circle was lately. Everyone counts the same; nothing here is per person.
export const HEAT_WINDOW_DAYS = 14;
/** An item weighs 1 now and this much less per HEAT_WINDOW_DAYS of age, so 0.5 on the last day. */
export const HEAT_DECAY = 0.5;
export const HEAT_POINTS = { meetup: 10, arrived: 5, plan: 3, poll: 1, chat: 0.2, chatCap: 10 } as const;
/** People in (host included) for a meetup to count, and for its host to be praised. */
export const HEAT_MEETUP_MIN_PEOPLE = 2;
export const HEAT_PRAISE_MIN_PEOPLE = 3;

/** Heat levels reuse the taco names. `at` is the heat score needed. */
export const HEAT_LEVELS = [
  { name: LEVELS[0].name, at: 0 },
  { name: LEVELS[1].name, at: 5 },
  { name: LEVELS[2].name, at: 15 },
  { name: LEVELS[3].name, at: 30 },
  { name: LEVELS[4].name, at: 50 },
  { name: LEVELS[5].name, at: 80 },
  { name: LEVELS[6].name, at: 120 },
] as const;
