import assert from "node:assert/strict";
import { test } from "node:test";
import { canHero, cardSelector, fadeFrames, insetOf, onScreen } from "../public/js/sheet-hero.js";

const VIEW = { width: 360, height: 640 };
const rect = (top: number, height = 100) => ({ top, bottom: top + height, left: 10, right: 350, width: 340, height });

test("cardSelector targets a card or compact row by kind and id, and escapes quotes", () => {
  assert.equal(cardSelector("plan", "abc"), ':is(article.card, button.compact-row)[data-plan="abc"]');
  assert.equal(cardSelector("social", 'a"b'), ':is(article.card, button.compact-row)[data-social="a\\"b"]');
});

test("onScreen: partly inside counts, fully above or below or empty does not", () => {
  assert.equal(onScreen(rect(100), VIEW), true);
  assert.equal(onScreen(rect(-50), VIEW), true);
  assert.equal(onScreen(rect(600), VIEW), true);
  assert.equal(onScreen(rect(-100), VIEW), false);
  assert.equal(onScreen(rect(640), VIEW), false);
  assert.equal(onScreen(rect(100, 0), VIEW), false);
  assert.equal(onScreen(null, VIEW), false);
});

test("onScreen: the saved page scroll moves the card the way the closing page will", () => {
  assert.equal(onScreen(rect(900), VIEW, 0), false);
  assert.equal(onScreen(rect(900), VIEW, 500), true);
  assert.equal(onScreen(rect(100), VIEW, 500), false);
});

test("canHero needs motion allowed and a card", () => {
  const card = {};
  assert.equal(canHero({ reduced: false, card }), true);
  assert.equal(canHero({ reduced: true, card }), false);
  assert.equal(canHero({ reduced: false, card: null }), false);
});

test("insetOf: the clip shows the rect, edges measured from the viewport sides", () => {
  const r = { left: 10, top: 100, width: 340, height: 200 };
  assert.equal(insetOf(r, VIEW, "12px"), "inset(100px 10px 340px 10px round 12px)");
  assert.equal(insetOf({ left: 0, top: 0, width: 360, height: 640 }, VIEW), "inset(0px 0px 0px 0px round 0px)");
});

test("fadeFrames maps [offset, opacity] pairs to keyframes", () => {
  assert.deepEqual(fadeFrames([[0, 1], [0.35, 0]]), [{ offset: 0, opacity: 1 }, { offset: 0.35, opacity: 0 }]);
});
