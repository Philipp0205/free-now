import assert from "node:assert/strict";
import test from "node:test";
import {
  WRAPPED_YEAR,
  cardsFor,
  dismissKey,
  dismissWrapped,
  isQuiet,
  isWrappedDismissed,
  wrappedYear,
} from "../public/js/wrapped/wrapped-logic.js";
import { awardLine, cardText, summaryRows, sinceNote } from "../public/js/wrapped/wrapped-copy.js";

// Local noon, so the test holds in any time zone.
const local = (year: number, month: number, day: number) => new Date(year, month - 1, day, 12).getTime();

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
  };
}

const EMPTY = {
  year: 2026, eventsSince: "2026-09-09", plansJoined: 0, plansHosted: 0, freeNowPresses: 0, messagesSent: 0,
  topBuddies: [], busiestMonth: null, busiestWeekday: null, circles: 0, circlesJoined: 0,
};
const FULL = {
  ...EMPTY, plansJoined: 3, plansHosted: 1, freeNowPresses: 2, messagesSent: 5,
  topBuddies: [{ id: "b", name: "Bea", shared: 4 }],
  busiestMonth: { month: 11, count: 3 }, busiestWeekday: { weekday: 6, count: 3 }, circles: 2, circlesJoined: 1,
};

test("Wrapped is offered in December and January only", () => {
  assert.equal(wrappedYear(local(2026, 11, 30)), null);
  assert.equal(wrappedYear(local(2026, 12, 1)), 2026);
  assert.equal(wrappedYear(local(2026, 12, 31)), 2026);
  assert.equal(wrappedYear(local(2027, 1, 31)), 2026);
  assert.equal(wrappedYear(local(2027, 2, 1)), null);
  assert.equal(wrappedYear(local(2026, 6, 15)), null);
  assert.equal(WRAPPED_YEAR, 2026);
});

test("dismissing is saved per year", () => {
  const storage = memoryStorage();
  assert.equal(dismissKey(2026), "fn_wrapped_dismissed_2026");
  assert.equal(isWrappedDismissed(2026, storage), false);
  dismissWrapped(2026, storage);
  assert.equal(storage.getItem("fn_wrapped_dismissed_2026"), "1");
  assert.equal(isWrappedDismissed(2026, storage), true);
  assert.equal(isWrappedDismissed(2027, storage), false);
  const broken = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
  assert.equal(isWrappedDismissed(2026, broken), false);
  assert.doesNotThrow(() => dismissWrapped(2026, broken));
});

test("cards come in order and empty ones are skipped", () => {
  assert.deepEqual(cardsFor(FULL).map((card) => card.id), ["intro", "plans", "presses", "messages", "buddies", "busiest", "circles", "summary"]);
  assert.deepEqual(
    cardsFor({ ...FULL, plansJoined: 0, plansHosted: 0, freeNowPresses: 0, topBuddies: [], busiestMonth: null, busiestWeekday: null }).map((card) => card.id),
    ["intro", "messages", "circles", "summary"],
  );
  assert.deepEqual(cardsFor({ ...FULL, plansJoined: 0, plansHosted: 2 }).map((card) => card.id).slice(0, 2), ["intro", "plans"]);
  assert.deepEqual(cardsFor({ ...FULL, busiestMonth: null }).find((card) => card.id === "busiest"), { id: "busiest", month: null, weekday: FULL.busiestWeekday });
});

test("the awards card follows buddies, or takes their place, and is skipped when empty", () => {
  const win = { id: "b", name: "Bea", count: 5, isMe: false };
  const circleAwards = [{ circleId: "c1", circleName: "friends", activity: 6, topHost: win, topJoiner: null }];
  const ids = (data: object) => cardsFor(data as typeof FULL).map((card) => card.id);
  assert.deepEqual(ids({ ...FULL, circleAwards }), ["intro", "plans", "presses", "messages", "buddies", "awards", "busiest", "circles", "summary"]);
  assert.deepEqual(ids({ ...FULL, topBuddies: [], circleAwards }), ["intro", "plans", "presses", "messages", "awards", "busiest", "circles", "summary"]);
  assert.deepEqual(cardsFor({ ...FULL, circleAwards } as typeof FULL).find((card) => card.id === "awards"), { id: "awards", circles: circleAwards });
  assert.ok(!ids({ ...FULL, circleAwards: [] }).includes("awards"));
  assert.equal(awardLine("Top host", win), "🏆 Top host: Bea, 5 plans");
  assert.equal(awardLine("Top joiner", { ...win, count: 1, isMe: true }), "🏆 Top joiner: You, 1 plan");
});

test("a quiet year is the intro and a summary", () => {
  assert.equal(isQuiet(EMPTY), true);
  assert.equal(isQuiet(FULL), false);
  assert.deepEqual(cardsFor(EMPTY).map((card) => card.id), ["intro", "summary"]);
  assert.deepEqual(cardsFor({ ...EMPTY, circles: 2 }).map((card) => card.id), ["intro", "summary"]);
  assert.equal(isQuiet({ ...EMPTY, circlesJoined: 1 }), true, "a new circle alone is still a quiet year");
  assert.equal(isQuiet({ ...EMPTY, messagesSent: 1 }), false);
});

test("the copy reads plainly and carries the since date", () => {
  assert.equal(cardText({ id: "plans", joined: 3, hosted: 1 }, 2026).big, "3");
  assert.match(cardText({ id: "plans", joined: 1, hosted: 0 }, 2026).line, /^plan joined/);
  assert.equal(cardText({ id: "busiest", month: FULL.busiestMonth, weekday: FULL.busiestWeekday }, 2026).big, "November");
  assert.match(cardText({ id: "busiest", month: null, weekday: FULL.busiestWeekday }, 2026).line, /Saturday/);
  assert.equal(cardText({ id: "intro" }, 2026).big, "Your 2026 Wrapped");
  assert.match(sinceNote("2026-09-09"), /since 9 September 2026/);
  assert.match(sinceNote("2027-02-01", 2026), /no event history remains for 2026/);
  assert.deepEqual(summaryRows(EMPTY), []);
  assert.deepEqual(summaryRows(FULL).map(([label]) => label), [
    "Plans joined", "Plans hosted", "Free now presses", "Messages sent", "Circles", "Circles joined", "Top buddy", "Busiest month", "Busiest day",
  ]);
  for (const text of [JSON.stringify(cardText({ id: "intro" }, 2026)), sinceNote("2026-09-09")]) assert.ok(!text.includes("\u2014"));
});

test("favourite category appears only when there is a known category", () => {
  const data = { ...FULL, favouriteCategory: { category: "coffee", count: 3 } };
  assert.equal(cardsFor(data).at(-2)?.id, "category");
  assert.equal(cardText({ id: "category", category: "coffee" }, 2026).big, "coffee");
  assert.deepEqual(summaryRows(data).at(-1), ["Favourite category", "coffee"]);
  assert.ok(!cardsFor(FULL).some((card) => card.id === "category"));
});
