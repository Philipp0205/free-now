import assert from "node:assert/strict";
import test from "node:test";
import { CATEGORY_KEYWORDS } from "../public/js/plans/category-keywords.js";
import { categoryOptions, matchCategories } from "../public/js/plans/category-match.js";
import { RULES } from "../src/social/category.js";

const values = (query: string) => matchCategories(query).map((o) => o.value);

test("an empty query lists every choice in picker order", () => {
  assert.deepEqual(values(""), ["auto", "food", "drinks", "coffee", "sport", "outdoors", "culture", "concert", "games", "party", "other"]);
  assert.equal(categoryOptions()[0].emoji, "");
});

test("names match by prefix, ignoring case", () => {
  assert.equal(values("CONC")[0], "concert");
  assert.equal(values("auto")[0], "auto");
});

test("keywords find their category", () => {
  assert.equal(values("kino")[0], "culture");
  assert.equal(values("bier")[0], "drinks");
  assert.equal(values("konz")[0], "concert");
  assert.equal(values("pizza")[0], "food");
});

test("accents are ignored", () => {
  assert.equal(values("cafe")[0], "coffee");
  assert.equal(values("café")[0], "coffee");
  assert.equal(values("dÖner")[0], "food");
});

test("typos and subsequences still match", () => {
  assert.equal(values("cofee")[0], "coffee");
  assert.equal(values("konzret")[0], "concert");
  assert.ok(values("cncrt").includes("concert"));
});

test("a name hit ranks above a keyword hit", () => {
  assert.equal(values("party")[0], "party");
  assert.equal(values("sport")[0], "sport");
});

test("nothing matches gibberish", () => {
  assert.deepEqual(values("zzqx"), []);
});

test("client keywords equal the server ones, without regex fragments", () => {
  const server = Object.fromEntries(RULES.map((rule) => [rule.category, [...rule.stems, ...rule.words].map((w) => w.replace(/\(\?!.*\)$/, ""))]));
  assert.deepEqual(CATEGORY_KEYWORDS, server);
});
