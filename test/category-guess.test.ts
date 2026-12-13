import assert from "node:assert/strict";
import test from "node:test";
import { guessCategory } from "../public/js/plans/category-match.js";
import { classifyCategory } from "../src/social/category.js";

const TITLES = [
  "Kino: Dune 3", "Heimkino bei mir", "Pizza am Freitag", "Bier und Kino", "Bar hopping", "Barbecue", "Wein trinken", "weinen",
  "Padel", "Run club", "Wanderung im See", "See", "Konzert", "Cocktails und Live Music", "Board games", "Karten spielen",
  "Geburtstag", "Rave", "Tacos", "", "Fussball", "Gym", "Coffee", "Museum", "Brunch und Film",
];

test("the title guess follows the server's priority order and keeps its misses", () => {
  assert.equal(guessCategory("Kino: Dune 3"), "culture");
  assert.equal(guessCategory("Pizza am Freitag"), "food");
  assert.equal(guessCategory("Bowling"), "");
  assert.equal(guessCategory(""), "");
});

test("obvious food words count, so a typed plan gets food", () => {
  for (const title of ["Tacos", "tacos tomorrow 7 at luigi's", "Burrito night", "Pizza", "Pasta", "Sushi", "Ramen", "Burger"]) {
    assert.equal(guessCategory(title), "food", title);
  }
});

test("drinks give way to a movie or concert word, like the server", () => {
  assert.equal(guessCategory("Bier und Kino"), "culture");
  assert.equal(guessCategory("Bier beim Konzert"), "concert");
  assert.equal(guessCategory("Bier"), "drinks");
});

test("short words match whole words only, and compounds ending in kino count", () => {
  assert.equal(guessCategory("Barbecue"), "food");
  assert.equal(guessCategory("Bars"), "drinks");
  assert.equal(guessCategory("Heimkino"), "culture");
  assert.equal(guessCategory("weinen"), "");
});

test("the guess equals the server's classification on a list of titles", () => {
  for (const title of TITLES) {
    const server = classifyCategory(title, null);
    assert.equal(guessCategory(title) || "other", server, title);
  }
});
