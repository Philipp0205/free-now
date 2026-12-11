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
