import assert from "node:assert/strict";
import test from "node:test";
import { evenSplit, itemSplit, proportional } from "../../src/chat/bill-math.js";

const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);

test("even split gives leftover cents one each to the first people", () => {
  assert.deepEqual(evenSplit(1000, 3), { shares: [334, 333, 333], unassignedCents: 0 });
  assert.deepEqual(evenSplit(1001, 3).shares, [334, 334, 333]);
  assert.deepEqual(evenSplit(5, 1).shares, [5]);
  assert.deepEqual(evenSplit(7, 0), { shares: [], unassignedCents: 7 });
});

test("an item goes to its claimer, a shared item splits with leftover to the first claimer", () => {
  const split = itemSplit([1000, 501], [[1], [0, 1]], 0, 2);
  assert.deepEqual(split.shares, [251, 1250]);
  assert.equal(split.unassignedCents, 0);
});

test("leftover cents follow people order, not claim order", () => {
  assert.deepEqual(itemSplit([100], [[2, 0, 1]], 0, 3).shares, [34, 33, 33]);
});

test("an unclaimed item is unassigned", () => {
  const split = itemSplit([800, 200], [[0], []], 0, 2);
  assert.deepEqual(split.shares, [800, 0]);
  assert.equal(split.unassignedCents, 200);
});

test("the tip follows item subtotals and the unclaimed part of it stays unassigned", () => {
  const split = itemSplit([600, 300, 100], [[0], [1], []], 100, 2);
  // Weights 600, 300 and 100 of 1000: tip 60, 30 and 10.
  assert.deepEqual(split.shares, [660, 330]);
  assert.equal(split.unassignedCents, 110);
});

test("proportional uses largest remainder and ties go to the lower index", () => {
  assert.deepEqual(proportional(100, [1, 1, 1]), [34, 33, 33]);
  assert.deepEqual(proportional(2, [1, 1, 1]), [1, 1, 0]);
  assert.deepEqual(proportional(10, [0, 0]), [0, 10]);
});

test("a tip with nothing claimed is all unassigned", () => {
  const split = itemSplit([500], [[]], 50, 2);
  assert.deepEqual(split.shares, [0, 0]);
  assert.equal(split.unassignedCents, 550);
});

test("shares plus unassigned always equal items plus tip, over many random bills", () => {
  let seed = 12345;
  const random = (max: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed % max;
  };
  for (let round = 0; round < 3000; round += 1) {
    const count = 1 + random(7);
    const items = Array.from({ length: 1 + random(12) }, () => 1 + random(random(2) ? 5000 : 1_000_000));
    const tip = random(3) === 0 ? 0 : random(200_000);
    const claimers = items.map(() => Array.from({ length: random(count + 1) }, () => random(count)));
    const split = itemSplit(items, claimers, tip, count);
    assert.equal(sum(split.shares) + split.unassignedCents, sum(items) + tip);
    assert.ok(split.shares.every((cents) => Number.isInteger(cents) && cents >= 0));
    const even = evenSplit(sum(items) + tip, count);
    assert.equal(sum(even.shares), sum(items) + tip);
    assert.ok(Math.max(...even.shares) - Math.min(...even.shares) <= 1);
  }
});
