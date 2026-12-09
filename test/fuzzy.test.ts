import assert from "node:assert/strict";
import test from "node:test";
import { fold, fuzzyFilter, fuzzyScore } from "../public/js/plans/fuzzy.js";

const NAMES = ["Bea", "Camille", "Daniel", "Émile", "Anna Maria", "Jo"];
const find = (query: string) => fuzzyFilter(query, NAMES);

test("fold drops case, accents and extra spaces", () => {
  assert.equal(fold("  Émile  "), "emile");
  assert.equal(fold("ANNA   Maria"), "anna maria");
  assert.equal(fold(null), "");
});

test("an empty query keeps everyone in the given order", () => {
  assert.deepEqual(find(""), NAMES);
  assert.deepEqual(find("   "), NAMES);
});

test("prefix, word prefix, substring and subsequence all match", () => {
  assert.deepEqual(find("cam"), ["Camille"]);
  assert.deepEqual(find("mar"), ["Anna Maria"]);
  assert.deepEqual(find("ill"), ["Camille"]);
  assert.deepEqual(find("cml"), ["Camille"]);
});

test("case and accents do not matter", () => {
  assert.deepEqual(find("EMILE"), ["Émile"]);
  assert.deepEqual(find("émile"), ["Émile"]);
  assert.deepEqual(find("dAn"), ["Daniel"]);
});

test("one typo still finds the name: substitution, insertion, deletion or swap", () => {
  assert.deepEqual(find("camile"), ["Camille"]);
  assert.deepEqual(find("dnaiel"), ["Daniel"]);
  assert.deepEqual(find("danial"), ["Daniel"]);
  assert.deepEqual(find("camilles"), ["Camille"]);
  assert.deepEqual(find("danel"), ["Daniel"]);
});

test("two typos, or a typo in a very short query, do not match", () => {
  assert.deepEqual(find("cmaile"), []);
  assert.deepEqual(find("xz"), []);
  assert.deepEqual(find("zq"), []);
});

test("prefix matches come before word, substring and typo matches", () => {
  const people = ["Marcus", "Anna Marcus", "Rosemarcus", "Mracus"];
  assert.deepEqual(fuzzyFilter("marc", people), people);
  assert.ok(fuzzyScore("marc", "Marcus") < fuzzyScore("marc", "Anna Marcus"));
  assert.ok(fuzzyScore("marc", "Anna Marcus") < fuzzyScore("marc", "Rosemarcus"));
  assert.ok(fuzzyScore("marc", "Rosemarcus") < fuzzyScore("marc", "Mracus"));
});

test("fuzzyFilter takes a text getter and keeps ties in their order", () => {
  const people = [{ id: "1", name: "Dan" }, { id: "2", name: "Danny" }, { id: "3", name: "Dana" }];
  assert.deepEqual(fuzzyFilter("dan", people, (person) => person.name).map((person) => person.id), ["1", "2", "3"]);
});
