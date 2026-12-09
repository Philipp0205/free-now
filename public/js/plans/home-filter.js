/**
 * Pure rules for the home filter chips (All, Joining, Repeating, Past): the saved choice and which
 * upcoming events each chip keeps. No DOM and no app state; the viewer's user id is passed in.
 */
import { isJoining } from "./joining-filter.js";

/** Chip ids in the order they are drawn. The first is the default. */
export const HOME_FILTERS = ["all", "joining", "repeating", "past"];

/** Where this device remembers the chosen chip. */
export const HOME_FILTER_KEY = "fn_home_filter";

function deviceStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/** The saved chip id, or "all" when nothing is saved, the value is unknown or the store is unreadable. */
export function readHomeFilter(storage = deviceStorage()) {
  try {
    const value = storage?.getItem(HOME_FILTER_KEY);
    return HOME_FILTERS.includes(value) ? value : "all";
  } catch {
    return "all";
  }
}

/** Remembers the chip on this device. A store that cannot be written is skipped. */
export function writeHomeFilter(filter, storage = deviceStorage()) {
  try {
    storage?.setItem(HOME_FILTER_KEY, HOME_FILTERS.includes(filter) ? filter : "all");
  } catch {
    /* storage off */
  }
}

/** The [kind, item] pairs a chip keeps, in the same order. Past is not filtered here: it has its own list. */
export function filterHomeEvents(events, filter, userId) {
  if (filter === "joining") return events.filter(([, item]) => isJoining(item, userId));
  // Repeating: the plan has a repeat rule (weekly, biweekly or monthly). Free now posts never repeat.
  if (filter === "repeating") return events.filter(([, item]) => Boolean(item?.recurrence));
  return events;
}
