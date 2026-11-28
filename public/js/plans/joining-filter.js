/**
 * Pure rules for the Joining only filter: which events it keeps, and clearing the old saved choice.
 * No DOM and no app state; the viewer's user id is passed in.
 */
import { isGoing } from "../map-pin.js";

/** The OLD key that once saved the choice. It is no longer read or written, only cleared. */
export const JOINING_ONLY_KEY = "fn_joining_only";

/** Removes the old saved choice so nobody keeps a stale "1". Returns false: the filter starts off. */
export function forgetSavedJoiningOnly(storage = globalThis.localStorage) {
  try {
    storage?.removeItem(JOINING_ONLY_KEY);
  } catch {
    /* storage off */
  }
  return false;
}

/** Keep what the person hosts, said In to, or marked Maybe. No reply and Can't join are hidden. */
export function isJoining(item, userId) {
  if (!userId) return true;
  if (item?.creator?.id === userId) return true;
  const mine = (item?.joined || []).find((person) => person?.id === userId);
  return isGoing(mine) || mine?.reply === "maybe";
}

/** The items to show: all of them while the filter is off, else only the ones the person is joining. */
export function filterJoining(items, on, userId) {
  return on ? items.filter((item) => isJoining(item, userId)) : items;
}
