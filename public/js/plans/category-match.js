import { CATEGORY_COPY } from "./category-copy.js";
import { CATEGORY_KEYWORDS } from "./category-keywords.js";
import { fuzzyScore } from "./fuzzy.js";

/** Every choice in picker order: Auto, the named categories, Other. Auto has no emoji. */
export function categoryOptions() {
  return [
    { value: "auto", emoji: "", name: CATEGORY_COPY.auto },
    ...Object.entries(CATEGORY_COPY.names).map(([value, entry]) => ({ value, emoji: entry.emoji, name: entry.name })),
    { value: "other", emoji: "", name: CATEGORY_COPY.other },
  ];
}

/** Lower is better, -1 is no match. A name hit beats a keyword hit of the same quality. */
function optionScore(query, option) {
  const scores = [];
  const byName = fuzzyScore(query, option.name);
  if (byName >= 0) scores.push(byName * 2);
  for (const word of CATEGORY_KEYWORDS[option.value] ?? []) {
    const byWord = fuzzyScore(query, word);
    if (byWord >= 0) scores.push(byWord * 2 + 1);
  }
  return scores.length ? Math.min(...scores) : -1;
}

/** The categories that match what is typed (name or keyword, fuzzy), best first. An empty query keeps all. */
export function matchCategories(query) {
  return categoryOptions()
    .map((option, index) => ({ option, index, score: optionScore(query, option) }))
    .filter((entry) => entry.score >= 0)
    .sort((a, b) => a.score - b.score || a.index - b.index)
    .map((entry) => entry.option);
}
