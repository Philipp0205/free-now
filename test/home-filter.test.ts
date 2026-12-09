import assert from "node:assert/strict";
import test from "node:test";
import { HOME_FILTER_KEY, filterHomeEvents, readHomeFilter, writeHomeFilter } from "../public/js/plans/home-filter.js";

function fakeStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => (data.has(key) ? data.get(key)! : null),
    setItem: (key: string, value: string) => { data.set(key, value); },
  };
}

const ME = "me";
const plan = (id: string, creator: string, recurrence: unknown = null, reply?: string) => ({
  id,
  creator: { id: creator },
  recurrence,
  joined: reply ? [{ id: ME, reply }] : [],
});
const EVENTS: [string, ReturnType<typeof plan>][] = [
  ["plan", plan("mine", ME)],
  ["plan", plan("in", "bea", null, "in")],
  ["plan", plan("maybe", "bea", "weekly", "maybe")],
  ["plan", plan("declined", "bea", "monthly", "declined")],
  ["social", plan("quiet", "bea")],
];
const ids = (list: [string, { id: string }][]) => list.map(([, item]) => item.id);

test("All keeps every event in the same order", () => {
  assert.deepEqual(ids(filterHomeEvents(EVENTS, "all", ME)), ["mine", "in", "maybe", "declined", "quiet"]);
});

test("Joining keeps hosted, In and Maybe", () => {
  assert.deepEqual(ids(filterHomeEvents(EVENTS, "joining", ME)), ["mine", "in", "maybe"]);
});

test("Repeating keeps events with a recurrence, whoever hosts them", () => {
  assert.deepEqual(ids(filterHomeEvents(EVENTS, "repeating", ME)), ["maybe", "declined"]);
  assert.deepEqual(ids(filterHomeEvents([["plan", plan("b", "bea", "biweekly")], ["social", plan("s", "bea")]], "repeating", ME)), ["b"]);
});

test("the saved chip is read back, and missing or unknown values fall back to all", () => {
  assert.equal(HOME_FILTER_KEY, "fn_home_filter");
  assert.equal(readHomeFilter(fakeStorage()), "all");
  for (const value of ["joining", "repeating", "past", "all"]) {
    const store = fakeStorage();
    writeHomeFilter(value, store);
    assert.equal(store.data.get(HOME_FILTER_KEY), value);
    assert.equal(readHomeFilter(store), value);
  }
  assert.equal(readHomeFilter(fakeStorage({ [HOME_FILTER_KEY]: "bogus" })), "all");
  assert.equal(readHomeFilter(fakeStorage({ [HOME_FILTER_KEY]: "" })), "all");
  const broken = { getItem: () => { throw new Error("off"); }, setItem: () => { throw new Error("off"); } };
  assert.equal(readHomeFilter(broken), "all");
  writeHomeFilter("past", broken);
});

test("writing an unknown chip saves all", () => {
  const store = fakeStorage();
  writeHomeFilter("nope", store);
  assert.equal(store.data.get(HOME_FILTER_KEY), "all");
});

test("Repeating keeps a plan whose recurrence is the JSON repeat rule object from #236", () => {
  const rule = { freq: "weekly", interval: 2, start: "2026-12-14", byDay: [1, 4] };
  const list: [string, ReturnType<typeof plan>][] = [["plan", plan("rule", "bea", rule)], ["plan", plan("plain", "bea")]];
  assert.deepEqual(ids(filterHomeEvents(list, "repeating", ME)), ["rule"]);
});
