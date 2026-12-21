/** Pure rules for Wrapped: when it is offered, which cards it has, and the dismiss mark. No DOM. */

/** The year the Account row always opens. */
export const WRAPPED_YEAR = 2026;

/** The year to offer on Now: December of a year and the January after it. Null the rest of the time. */
export function wrappedYear(now) {
  const date = new Date(now);
  const month = date.getMonth();
  if (month === 11) return date.getFullYear();
  if (month === 0) return date.getFullYear() - 1;
  return null;
}

export function dismissKey(year) {
  return `fn_wrapped_dismissed_${year}`;
}

export function isWrappedDismissed(year, storage = localStorage) {
  try {
    return storage.getItem(dismissKey(year)) === "1";
  } catch {
    return false;
  }
}

export function dismissWrapped(year, storage = localStorage) {
  try {
    storage.setItem(dismissKey(year), "1");
  } catch {
    /* private mode: it shows again next time */
  }
}

/** True when there is no activity to look back on: no plans, presses, messages or buddies. Circles alone do not count. */
export function isQuiet(data) {
  return data.plansJoined + data.plansHosted + data.freeNowPresses + data.messagesSent === 0
    && data.topBuddies.length === 0;
}

/** The cards in order, each with the numbers it shows. A card with nothing to say is left out. */
export function cardsFor(data) {
  const cards = [{ id: "intro" }];
  if (isQuiet(data)) return [...cards, { id: "summary", data }];
  if (data.plansJoined + data.plansHosted > 0) cards.push({ id: "plans", joined: data.plansJoined, hosted: data.plansHosted });
  if (data.freeNowPresses > 0) cards.push({ id: "presses", count: data.freeNowPresses });
  if (data.messagesSent > 0) cards.push({ id: "messages", count: data.messagesSent });
  if (data.topBuddies.length) cards.push({ id: "buddies", buddies: data.topBuddies });
  if (data.circleAwards?.length) cards.push({ id: "awards", circles: data.circleAwards });
  if (data.busiestMonth || data.busiestWeekday) {
    cards.push({ id: "busiest", month: data.busiestMonth, weekday: data.busiestWeekday });
  }
  if (data.circles > 0 || data.circlesJoined > 0) cards.push({ id: "circles", count: data.circles, joined: data.circlesJoined });
  if (data.favouriteCategory) cards.push({ id: "category", category: data.favouriteCategory.category });
  cards.push({ id: "summary", data });
  return cards;
}
