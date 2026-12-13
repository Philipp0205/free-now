import assert from "node:assert/strict";
import test from "node:test";
import { cardFields, initialExtras, noTouched } from "../public/js/plans/invite-card-logic.js";

const NOW = Date.parse("2026-12-13T12:00:00Z"); // a Sunday
const TZ = "Europe/Berlin";
const fresh = { touched: noTouched(), autoPlace: "", current: { date: "", time: "", place: "" } };

test("typed text fills the card", () => {
  const fields = cardFields("tacos tomorrow 7 at luigi's", NOW, TZ, fresh);
  assert.deepEqual(fields, { title: "tacos", date: "2026-12-14", time: "19:00", place: "luigi's", autoPlace: "luigi's" });
});

test("a date or time set by hand is not overwritten by later typing", () => {
  const touched = { date: true, time: true };
  const current = { date: "2026-12-20", time: "08:15", place: "" };
  const fields = cardFields("tacos tomorrow 7", NOW, TZ, { touched, autoPlace: "", current });
  assert.equal(fields.date, "2026-12-20");
  assert.equal(fields.time, "08:15");
  assert.equal(fields.title, "tacos");
});

test("a place picked by hand is kept, a place the parser wrote follows the text", () => {
  const byHand = cardFields("tacos at luigi's", NOW, TZ, { ...fresh, autoPlace: "", current: { date: "", time: "", place: "Delphi" } });
  assert.equal(byHand.place, "Delphi");
  const followed = cardFields("tacos at luigi", NOW, TZ, { ...fresh, autoPlace: "luigi's", current: { date: "", time: "", place: "luigi's" } });
  assert.equal(followed.place, "luigi");
  const cleared = cardFields("tacos", NOW, TZ, { ...fresh, autoPlace: "luigi's", current: { date: "", time: "", place: "luigi's" } });
  assert.equal(cleared.place, "");
});

test("without a day word the date stays empty", () => {
  assert.equal(cardFields("tacos", NOW, TZ, fresh).date, "");
});

test("an extra that already holds a value starts open", () => {
  assert.deepEqual(initialExtras({}), { description: false, link: false, end: false, repeat: false, who: false });
  const open = initialExtras({ description: "x", endUntil: "22:00", repeatKind: "weekly", invited: 2 });
  assert.deepEqual(open, { description: true, link: false, end: true, repeat: true, who: true });
  assert.equal(initialExtras({ repeatKind: "never" }).repeat, false);
});
