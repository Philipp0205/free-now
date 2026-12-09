import assert from "node:assert/strict";
import test from "node:test";
import { TACO_SEEN_KEY, levelUpMessage, readSeenLevel, shouldCelebrate, writeSeenLevel } from "../public/js/taco/taco-logic.js";

function fakeStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => (data.has(key) ? data.get(key)! : null),
    setItem: (key: string, value: string) => { data.set(key, value); },
  };
}

test("shouldCelebrate: only when a level was stored and the new one is higher", () => {
  assert.equal(shouldCelebrate(null, 3), false, "first ever load is silent");
  assert.equal(shouldCelebrate(undefined, 3), false);
  assert.equal(shouldCelebrate(0, 0), false);
  assert.equal(shouldCelebrate(2, 2), false);
  assert.equal(shouldCelebrate(3, 2), false);
  assert.equal(shouldCelebrate(0, 1), true);
  assert.equal(shouldCelebrate(2, 6), true);
});

test("seen level: none stored reads null, a stored level round trips, junk reads null", () => {
  const storage = fakeStorage();
  assert.equal(TACO_SEEN_KEY, "fn_taco_level_seen");
  assert.equal(readSeenLevel(storage), null);
  writeSeenLevel(storage, 0);
  assert.equal(readSeenLevel(storage), 0);
  writeSeenLevel(storage, 4);
  assert.equal(readSeenLevel(storage), 4);
  assert.equal(readSeenLevel(fakeStorage({ [TACO_SEEN_KEY]: "nope" })), null);
});

test("levelUpMessage names the new ingredient and says nothing for the empty shell", () => {
  assert.equal(levelUpMessage({ level: 2, name: "Lettuce" }), "Level up! Your taco got Lettuce");
  assert.equal(levelUpMessage({ level: 0, name: "Empty shell" }), "");
  assert.equal(levelUpMessage(null), "");
});
