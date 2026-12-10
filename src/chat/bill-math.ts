/** Pure money math for split bills. All integer cents, no DB and no I/O. People are indexes in the stored people order. */

export type BillSplit = {
  /** Cents per person, in people order. */
  shares: number[];
  /** Cents nobody has claimed yet, tip share included. */
  unassignedCents: number;
};

/** Splits `amount` among the given person indexes. Leftover cents go one each to the first indexes, in order. */
function spread(amount: number, who: number[], into: number[]): void {
  const base = Math.floor(amount / who.length);
  const extra = amount - base * who.length;
  who.forEach((person, at) => {
    into[person] += base + (at < extra ? 1 : 0);
  });
}

/** Everyone pays the same: the total split among `count` people, leftover cents one each from the first. */
export function evenSplit(totalCents: number, count: number): BillSplit {
  const shares = new Array<number>(count).fill(0);
  if (count === 0) return { shares, unassignedCents: totalCents };
  spread(totalCents, shares.map((_, index) => index), shares);
  return { shares, unassignedCents: 0 };
}

/**
 * Splits `total` over `weights` in proportion, by largest remainder. Ties go to the lower index.
 * Always adds up to `total` exactly. With no weight at all, the last slot takes everything.
 */
export function proportional(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  const out = new Array<number>(weights.length).fill(0);
  if (sum <= 0) {
    out[out.length - 1] = total;
    return out;
  }
  const rest = weights.map((weight) => (total * weight) % sum);
  weights.forEach((weight, index) => {
    out[index] = Math.floor((total * weight) / sum);
  });
  const left = total - out.reduce((a, b) => a + b, 0);
  const order = weights.map((_, index) => index).sort((a, b) => rest[b] - rest[a] || a - b);
  for (let at = 0; at < left; at += 1) out[order[at]] += 1;
  return out;
}

/**
 * Each item splits among the people who claimed it. An unclaimed item is unassigned. The tip follows the
 * item subtotals (the unclaimed items' part of it stays unassigned). sum(shares) + unassignedCents is always items + tip.
 */
export function itemSplit(itemCents: number[], claimers: number[][], tipCents: number, count: number): BillSplit {
  const subtotals = new Array<number>(count).fill(0);
  let unclaimed = 0;
  itemCents.forEach((amount, index) => {
    const who = [...new Set(claimers[index] ?? [])].sort((a, b) => a - b);
    if (who.length === 0) unclaimed += amount;
    else spread(amount, who, subtotals);
  });
  const tips = proportional(tipCents, [...subtotals, unclaimed]);
  return {
    shares: subtotals.map((cents, index) => cents + tips[index]),
    unassignedCents: unclaimed + tips[count],
  };
}
