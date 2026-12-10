import assert from "node:assert/strict";
import test from "node:test";
import { CATEGORIES, classifyCategory, type Category } from "../../src/social/category.js";

const cases: Array<[string, string, Category]> = [
  ["Sushi night", "", "food"],
  ["Pizza", "", "food"],
  ["Dinner at Marios", "", "food"],
  ["Lunch", "", "food"],
  ["Brunch am Sonntag", "", "food"],
  ["Grillen im Park", "", "food"],
  ["Restaurant Besuch", "", "food"],
  ["Abendessen bei mir", "", "food"],
  ["Essen gehen", "", "food"],
  ["Barbecue", "", "food"],
  ["BBQ at Sam's", "", "food"],
  ["Bier trinken", "", "drinks"],
  ["Beer garden", "", "drinks"],
  ["Biergarten", "", "drinks"],
  ["Drinks after work", "", "drinks"],
  ["Wein und Käse", "", "drinks"],
  ["Cocktails", "", "drinks"],
  ["Aperol time", "", "drinks"],
  ["Bar hopping", "", "drinks"],
  ["Pub quiz", "", "drinks"],
  ["Stammtisch", "", "drinks"],
  ["Kaffee?", "", "coffee"],
  ["Coffee catch up", "", "coffee"],
  ["Cafe um die Ecke", "", "coffee"],
  ["Café Besuch", "", "coffee"],
  ["Padel doubles", "", "sport"],
  ["Tennis", "", "sport"],
  ["Fussball", "", "sport"],
  ["Football Sunday", "", "sport"],
  ["Laufen im Park", "", "sport"],
  ["Morning run", "", "sport"],
  ["Gym", "", "sport"],
  ["Yoga", "", "sport"],
  ["Bouldern", "", "sport"],
  ["Volleyball am Strand", "", "sport"],
  ["Schwimmen", "", "sport"],
  ["Hike", "", "outdoors"],
  ["Wandern", "", "outdoors"],
  ["Spaziergang", "", "outdoors"],
  ["Walk in the park", "", "outdoors"],
  ["Picknick", "", "outdoors"],
  ["Camping weekend", "", "outdoors"],
  ["Radtour", "", "outdoors"],
  ["Am See", "", "outdoors"],
  ["Kino", "", "culture"],
  ["Film night", "", "culture"],
  ["Museum", "", "culture"],
  ["Konzert", "", "concert"],
  ["Concert", "", "concert"],
  ["Gig at the club", "", "concert"],
  ["Live music", "", "concert"],
  ["Live-Musik im Park", "", "concert"],
  ["Livemusik", "", "concert"],
  ["Musikfestival", "", "concert"],
  ["Music festival", "", "concert"],
  ["Konzert danach Bier", "", "concert"],
  ["Movie night", "", "culture"],
  ["Movies", "", "culture"],
  ["Cinema night", "", "culture"],
  ["Movie night: Harry Potter", "", "culture"],
  ["Harry Potter and the Goblet of Fire", "", "other"],
  ["Kino mit Bier", "", "culture"],
  ["Film + Bier", "", "culture"],
  ["Movie night with drinks", "", "culture"],
  ["Movie night", "bring drinks", "culture"],
  ["Heimkino", "", "culture"],
  ["Netflix and popcorn", "", "culture"],
  ["weinen", "", "other"],
  ["Wein", "", "drinks"],
  ["Weinprobe", "", "drinks"],
  ["Theater", "", "culture"],
  ["Ausstellung", "", "culture"],
  ["Comedy show", "", "culture"],
  ["Spieleabend", "", "games"],
  ["Board game evening", "", "games"],
  ["Brettspiele", "", "games"],
  ["Poker", "", "games"],
  ["Switch zocken", "", "games"],
  ["Schach", "", "games"],
  ["Chess", "", "games"],
  ["Party", "", "party"],
  ["Geburtstag von Bea", "", "party"],
  ["Birthday", "", "party"],
  ["Disco", "", "party"],
  ["Tanzen", "", "party"],
  ["Festival", "", "party"],
  ["Meeting", "", "other"],
  ["", "", "other"],
];

for (const [title, description, want] of cases) {
  test(`"${title}" is ${want}`, () => {
    assert.equal(classifyCategory(title, description), want);
  });
}

test("matching ignores case", () => {
  assert.equal(classifyCategory("SUSHI", ""), "food");
  assert.equal(classifyCategory("kInO", ""), "culture");
  assert.equal(classifyCategory("CAFÉ", ""), "coffee");
});

test("the title wins over the description", () => {
  assert.equal(classifyCategory("Kino", "danach Pizza und Bier"), "culture");
  assert.equal(classifyCategory("Padel", "Kaffee danach"), "sport");
});

test("the description is read only when the title has no match", () => {
  assert.equal(classifyCategory("Treffen", "wir gehen ins Museum"), "culture");
  assert.equal(classifyCategory("Meeting", "bring Pizza mit"), "food");
  assert.equal(classifyCategory("Meeting", null), "other");
  assert.equal(classifyCategory("Meeting", "nothing special"), "other");
});

test("movies and concerts beat drinks, and every other pair keeps the old order", () => {
  assert.equal(classifyCategory("Bier und Kino", ""), "culture");
  assert.equal(classifyCategory("Bier danach Konzert", ""), "concert");
  assert.equal(classifyCategory("Kaffee und Bier", ""), "drinks");
  assert.equal(classifyCategory("Bier und Museum", ""), "drinks");
  assert.equal(classifyCategory("Kino nach dem Laufen", ""), "sport");
  assert.equal(classifyCategory("Dinner and drinks", ""), "food");
  assert.equal(classifyCategory("Birthday dinner", ""), "food");
  assert.equal(classifyCategory("Kaffee und Kino", ""), "coffee");
});

test("short words do not match inside other words", () => {
  assert.equal(classifyCategory("Barcelona trip", ""), "other");
  assert.equal(classifyCategory("Barbecue", ""), "food");
  assert.equal(classifyCategory("Seminar", ""), "other");
  assert.equal(classifyCategory("Rundgang", ""), "other");
  assert.equal(classifyCategory("Clubhouse planning", ""), "other");
  assert.equal(classifyCategory("Bergmann", ""), "other");
  assert.equal(classifyCategory("Kinder", ""), "other");
  assert.equal(classifyCategory("Gymnasium", ""), "other");
  assert.equal(classifyCategory("Walker", ""), "other");
});

test("CATEGORIES lists the ten values with concert after culture and other last", () => {
  assert.equal(CATEGORIES.length, 10);
  assert.equal(CATEGORIES.indexOf("concert"), CATEGORIES.indexOf("culture") + 1);
  assert.equal(CATEGORIES[CATEGORIES.length - 1], "other");
});
