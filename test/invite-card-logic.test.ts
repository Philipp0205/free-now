import assert from "node:assert/strict";
import test from "node:test";
import { cardFields, initialExtras, noTouched, planKind } from "../public/js/plans/invite-card-logic.js";

const NOW = Date.parse("2026-12-13T12:00:00Z"); // a Sunday
const TZ = "Europe/Berlin";
const fresh = { touched: noTouched(), autoPlace: "", current: { date: "", time: "", place: "" } };

test("typed text fills the card", () => {
  const fields = cardFields("tacos tomorrow 7 at luigi's", NOW, TZ, fresh);
  assert.deepEqual(fields, { title: "tacos", date: "2026-12-14", time: "19:00", place: "luigi's", autoPlace: "luigi's" });
});

test("a date or time set by hand is not overwritten by later typing", () => {
  const touched = { ...noTouched(), date: true, time: true };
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

test("a title edited by hand is not overwritten by later typing", () => {
  const touched = { ...noTouched(), title: true };
  const fields = cardFields("tacos tomorrow 7 at luigi's", NOW, TZ, { touched, autoPlace: "", current: { title: "Taco night", date: "", time: "", place: "" } });
  assert.equal(fields.title, "Taco night");
  assert.equal(fields.time, "19:00");
  assert.equal(cardFields("pizza", NOW, TZ, { touched: noTouched(), autoPlace: "", current: { title: "Taco night", date: "", time: "", place: "" } }).title, "pizza");
});

test("without a day word the date stays empty", () => {
  assert.equal(cardFields("tacos", NOW, TZ, fresh).date, "");
});

// NOW is 13:00 in Berlin on 2026-12-13.
test("no time, or a time within the next hour today, is a now plan", () => {
  assert.equal(planKind("", "", NOW, TZ), "now");
  assert.equal(planKind("2026-12-13", "", NOW, TZ), "now");
  assert.equal(planKind("", "13:00", NOW, TZ), "now");
  assert.equal(planKind("2026-12-13", "14:00", NOW, TZ), "now");
});

test("a later time, another day, or a day with no time is a later plan", () => {
  assert.equal(planKind("2026-12-13", "14:01", NOW, TZ), "later");
  assert.equal(planKind("", "20:00", NOW, TZ), "later");
  assert.equal(planKind("2026-12-13", "12:59", NOW, TZ), "later");
  assert.equal(planKind("2026-12-14", "", NOW, TZ), "later");
  assert.equal(planKind("2026-12-14", "13:30", NOW, TZ), "later");
});

test("the typed text decides now or later", () => {
  const kind = (text: string) => {
    const f = cardFields(text, NOW, TZ, fresh);
    return planKind(f.date, f.time, NOW, TZ);
  };
  assert.equal(kind("Pizza"), "now");
  assert.equal(kind("Kino heute 20:00 Delphi"), "later");
  assert.equal(kind("Kaffee morgen"), "later");
  assert.equal(kind("Kaffee um 13:30"), "now");
});

test("an extra that already holds a value starts open", () => {
  assert.deepEqual(initialExtras({}), { description: false, link: false, end: false, repeat: false, who: false });
  const open = initialExtras({ description: "x", endUntil: "22:00", repeatKind: "weekly", invited: 2 });
  assert.deepEqual(open, { description: true, link: false, end: true, repeat: true, who: true });
  assert.equal(initialExtras({ repeatKind: "never" }).repeat, false);
});
