// The mascots a circle can pick. Keep in step with public/js/home/mascots.js (a test checks it).
export const DEFAULT_MASCOT = "taco";

export const MASCOT_IDS = [
  "taco", "cat", "fox", "panda", "frog", "penguin", "unicorn", "ghost",
  "bicycle", "biceps", "running-shoe", "soccer-ball",
  "wine", "popcorn", "guitar", "books", "coffee",
  "pizza", "avocado", "burrito",
] as const;

export function isMascotId(value: unknown): value is (typeof MASCOT_IDS)[number] {
  return typeof value === "string" && (MASCOT_IDS as readonly string[]).includes(value);
}

/** The mascot of a circle row: the stored id, or the taco when none is stored. */
export function mascotOf(stored: string | null | undefined): string {
  return isMascotId(stored) ? stored : DEFAULT_MASCOT;
}
