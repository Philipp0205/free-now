import assert from "node:assert/strict";
import test from "node:test";
import { JOINING_ONLY_KEY, filterJoining, forgetSavedJoiningOnly, isJoining } from "../public/js/plans/joining-filter.js";

function fakeStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => (data.has(key) ? data.get(key)! : null),
    removeItem: (key: string) => { data.delete(key); },
  };
}

const ME = "me";
const host = (id: string) => ({ id, name: id });
const item = (creator: string, replies: [string, string][] = []) => ({
  creator: host(creator),
  joined: replies.map(([id, reply]) => ({ id, reply })),
});

test("the old key keeps its name and the filter starts off", () => {
  assert.equal(JOINING_ONLY_KEY, "fn_joining_only");
  assert.equal(forgetSavedJoiningOnly(fakeStorage()), false);
});

test("forgetSavedJoiningOnly removes a saved 1 or 0 and leaves other keys", () => {
  for (const saved of ["1", "0"]) {
    const store = fakeStorage({ [JOINING_ONLY_KEY]: saved, other: "x" });
    assert.equal(forgetSavedJoiningOnly(store), false);
    assert.equal(store.data.has(JOINING_ONLY_KEY), false, saved);
    assert.equal(store.data.get("other"), "x");
  }
});

test("forgetSavedJoiningOnly tolerates missing and broken storage", () => {
  const broken = { removeItem: () => { throw new Error("blocked"); } };
  assert.equal(forgetSavedJoiningOnly(null), false);
  assert.equal(forgetSavedJoiningOnly(broken), false);
});

test("host, In and Maybe are kept; Can't join and no reply are hidden", () => {
  assert.equal(isJoining(item(ME), ME), true, "hosted plan");
  assert.equal(isJoining({ creator: host(ME) }, ME), true, "a Free now post they host");
  for (const reply of ["coming", "join", "in", "maybe"]) {
    assert.equal(isJoining(item("other", [[ME, reply]]), ME), true, reply);
  }
  assert.equal(isJoining(item("other", [[ME, "declined"]]), ME), false, "declined");
  assert.equal(isJoining(item("other", [["third", "in"]]), ME), false, "someone else's reply");
  assert.equal(isJoining(item("other"), ME), false, "no reply");
});

test("filterJoining leaves the list alone while off", () => {
  const list = [item(ME), item("other")];
  assert.equal(filterJoining(list, false, ME), list);
  assert.deepEqual(filterJoining(list, true, ME), [list[0]]);
});
