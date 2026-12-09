/** A tiny fuzzy matcher for short names. Pure: nothing here touches the DOM. */

/** Lower case, no accents, single spaces. */
export function fold(text) {
  return String(text ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim().replace(/\s+/g, " ");
}

/** Whether `a` and `b` are the same or one substitution, insertion, deletion or swap apart. */
function withinOneEdit(a, b) {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (a.length === b.length) {
    if (a.slice(i + 1) === b.slice(i + 1)) return true;
    return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
  }
  const [long, short] = a.length > b.length ? [a, b] : [b, a];
  return long.slice(i + 1) === short.slice(i);
}

/** Whether the letters of `query` appear in `text` in order. */
function isSubsequence(query, text) {
  let at = 0;
  for (const char of text) if (char === query[at]) at++;
  return at === query.length;
}

/** Whether `query` is one edit away from the start of a word of `text`, or from the whole text. */
function nearWordStart(query, text) {
  if (query.length < 4) return false;
  const starts = [0, ...[...text.matchAll(/ /g)].map((m) => m.index + 1)];
  return starts.some((start) => {
    const word = text.slice(start);
    return [query.length - 1, query.length, query.length + 1].some((len) => withinOneEdit(query, word.slice(0, len)));
  });
}

/** Lower is better, -1 is no match. Prefix, then word prefix, then substring, then subsequence, then one typo. */
export function fuzzyScore(query, text) {
  const q = fold(query);
  const t = fold(text);
  if (!q) return 0;
  if (t.startsWith(q)) return 0;
  if (t.includes(` ${q}`)) return 1;
  if (t.includes(q)) return 2;
  if (q.length >= 2 && isSubsequence(q, t)) return 3;
  return nearWordStart(q, t) ? 4 : -1;
}

/** The items that match `query`, best first, ties in their given order. An empty query keeps every item. */
export function fuzzyFilter(query, items, textOf = (item) => item) {
  return items
    .map((item, index) => ({ item, index, score: fuzzyScore(query, textOf(item)) }))
    .filter((entry) => entry.score >= 0)
    .sort((a, b) => a.score - b.score || a.index - b.index)
    .map((entry) => entry.item);
}
