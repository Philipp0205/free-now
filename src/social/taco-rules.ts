// The one place for taco numbers. Levels follow points earned in the last WINDOW_DAYS days.
export const WINDOW_DAYS = 60;
export const JOIN_POINTS = 1;
export const HOST_POINTS = 3;
export const HOST_BONUS_PER_GUEST = 1;
export const HOST_BONUS_CAP = 5;
export const EXPIRING_SOON_DAYS = 7;

/** Taco levels. `at` is the points needed. Level 0 is the empty shell. */
export const LEVELS = [
  { name: "Empty shell", at: 0 },
  { name: "Meat", at: 3 },
  { name: "Lettuce", at: 8 },
  { name: "Cheese", at: 15 },
  { name: "Tomato", at: 30 },
  { name: "Salsa", at: 60 },
  { name: "Fully loaded", at: 120 },
] as const;
