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

/** Keywords the server only matches as a whole word (optional plural s), like "bar". The rest match a word start. */
const WHOLE_WORDS = new Set(["bar", "pub", "wine", "run", "gym", "walk", "bike", "see", "berg", "lake", "oper", "gig", "club", "rave", "karten", "switch", "chess", "board game", "board games"]);
/** Movie and concert words that win over drinks, as on the server. */
const BEATS_DRINKS = ["kino", "film", "movie", "cinema", "konzert", "concert", "live-musik", "livemusik", "live music", "gig"];
/** A German compound ending in kino, like Heimkino. */
const COMPOUND_KINO = /\p{L}+kino(?![\p{L}\p{N}])/iu;
const BEFORE = "(?<![\\p{L}\\p{N}])";

function wordRegex(word) {
  const tail = WHOLE_WORDS.has(word) ? "s?(?![\\p{L}\\p{N}])" : word === "wein" ? "(?!en|erlich)" : "";
  return new RegExp(`${BEFORE}${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}${tail}`, "iu");
}

const hits = (text, words) => words.some((word) => wordRegex(word).test(text));

/** The category the server would pick from this text (first in priority order wins), or "" for other. Pure, for the AUTO chip. */
export function guessCategory(text) {
  const found = Object.keys(CATEGORY_KEYWORDS).find((value) => hits(text, CATEGORY_KEYWORDS[value])
    || (value === "culture" && COMPOUND_KINO.test(text)));
  if (found !== "drinks") return found ?? "";
  const better = ["culture", "concert"].find((value) => hits(text, CATEGORY_KEYWORDS[value].filter((word) => BEATS_DRINKS.includes(word))));
  return better ?? found;
}
