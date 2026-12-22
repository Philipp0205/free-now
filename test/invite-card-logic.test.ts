import assert from "node:assert/strict";
import test from "node:test";
import { cardFields, initialExtras, noAuto, noTouched, planKind, whoIds } from "../public/js/plans/invite-card-logic.js";

const NOW = Date.parse("2026-12-13T12:00:00Z"); // a Sunday
const TZ = "Europe/Berlin";
const fresh = { touched: noTouched(), autoPlace: "", current: { date: "", time: "", place: "" } };

test("typed text fills the card", () => {
  const fields = cardFields("tacos tomorrow 7 at luigi's", NOW, TZ, fresh);
  assert.deepEqual(fields, {
    title: "tacos", date: "2026-12-14", time: "19:00", place: "luigi's", autoPlace: "luigi's",
    description: "", link: "", repeat: "", who: "", everyone: false, unmatched: [], auto: noAuto(),
  });
});

const PEOPLE = [{ id: "u-max", name: "Max" }, { id: "u-tim", name: "Tim" }];
const EXAMPLE = "Tacos every tuesday 7pm at luigis. https://luigis.example with max, tim";
const withPeople = (current: Record<string, string>, auto = noAuto()) => ({ ...fresh, people: PEOPLE, auto, current: { date: "", time: "", place: "", ...current } });

test("invite everyone clears automatically selected friends, but not a manual choice", () => {
  const typed = cardFields(EXAMPLE, NOW, TZ, withPeople({}));
  const all = cardFields("Tacos. invite everyone", NOW, TZ, withPeople({ who: typed.who }, typed.auto));
  assert.equal(all.who, "");
  assert.equal(all.everyone, true);
  const manual = cardFields("Tacos. invite everyone", NOW, TZ, withPeople({ who: "u-tim" }, typed.auto));
  assert.equal(manual.who, "u-tim");
});

test("repeat, link and friends read from the text fill their fields and are remembered as auto", () => {
  const fields = cardFields(EXAMPLE, NOW, TZ, withPeople({}));
  assert.deepEqual({ date: fields.date, time: fields.time, repeat: fields.repeat, link: fields.link, who: whoIds(fields.who) }, { date: "2026-12-15", time: "19:00", repeat: "weekly", link: "https://luigis.example", who: ["u-max", "u-tim"] });
  assert.deepEqual(fields.auto, { description: "", link: "https://luigis.example", repeat: "weekly", who: "u-max,u-tim" });
});

test("a description, link, repeat or friends set by hand is not overwritten by later typing", () => {
  const typed = cardFields(EXAMPLE, NOW, TZ, withPeople({}));
  const byHand = cardFields(`${EXAMPLE} again`, NOW, TZ, withPeople({ link: "https://mine.example", repeat: "daily", who: "u-tim", description: "Mine" }, typed.auto));
  assert.deepEqual({ link: byHand.link, repeat: byHand.repeat, who: byHand.who, description: byHand.description }, { link: "https://mine.example", repeat: "daily", who: "u-tim", description: "Mine" });
  assert.deepEqual(byHand.auto, typed.auto, "the auto values stay what the parser last wrote");
  const cleared = cardFields(EXAMPLE, NOW, TZ, withPeople({ link: "", repeat: "", who: "" }, typed.auto));
  assert.deepEqual({ link: cleared.link, repeat: cleared.repeat, who: cleared.who }, { link: "", repeat: "", who: "" }, "emptying a field by hand keeps it empty");
});

test("a field the parser wrote follows the text, and empties when the words go", () => {
  const typed = cardFields(EXAMPLE, NOW, TZ, withPeople({}));
  const now = { link: typed.link, repeat: typed.repeat, who: typed.who };
  const changed = cardFields("Tacos every day at luigis. https://other.example with tim", NOW, TZ, withPeople(now, typed.auto));
  assert.deepEqual({ link: changed.link, repeat: changed.repeat, who: changed.who }, { link: "https://other.example", repeat: "daily", who: "u-tim" });
  const gone = cardFields("Tacos", NOW, TZ, withPeople({ link: changed.link, repeat: changed.repeat, who: changed.who }, changed.auto));
  assert.deepEqual({ link: gone.link, repeat: gone.repeat, who: gone.who, description: gone.description }, { link: "", repeat: "", who: "", description: "" });
});

test("a with-phrase of strangers is unmatched, not invited, and not the description", () => {
  const text = "Tacos every tuesday 7pm at luigis. Bring cash https://luigis.example/menu with max, tim";
  const none = cardFields(text, NOW, TZ, { ...fresh, current: { date: "", time: "", place: "" } });
  assert.deepEqual({ description: none.description, who: none.who, unmatched: none.unmatched, link: none.link }, { description: "Bring cash", who: "", unmatched: ["max", "tim"], link: "https://luigis.example/menu" });
  const part = cardFields(text, NOW, TZ, withPeople({}));
  assert.deepEqual({ who: whoIds(part.who), unmatched: part.unmatched, description: part.description }, { who: ["u-max", "u-tim"], unmatched: [], description: "Bring cash" });
  const half = cardFields("Tacos with max, zed", NOW, TZ, withPeople({}));
  assert.deepEqual({ who: whoIds(half.who), unmatched: half.unmatched }, { who: ["u-max"], unmatched: ["zed"] });
  const de = cardFields("Pizza mit Max und Zed. Kasse", NOW, TZ, withPeople({}));
  assert.deepEqual({ who: whoIds(de.who), unmatched: de.unmatched, description: de.description }, { who: ["u-max"], unmatched: ["Zed"], description: "Kasse" });
});

test("a description is filled from the text and kept when edited by hand", () => {
  const typed = cardFields("Kino heute 20 Uhr. Bring cash", NOW, TZ, fresh);
  assert.equal(typed.description, "Bring cash");
  const byHand = cardFields("Kino heute 20 Uhr. Bring cash please", NOW, TZ, { ...fresh, auto: typed.auto, current: { date: "", time: "", place: "", description: "Doors at 19:30" } });
  assert.equal(byHand.description, "Doors at 19:30");
});

// NOW is 13:00 in Berlin on 2026-12-13, a Sunday.
test("a repeat with no day starts today, or at the next turn when its time has passed", () => {
  assert.equal(cardFields("Yoga every day", NOW, TZ, fresh).date, "2026-12-13");
  assert.equal(cardFields("Yoga every day 20:00", NOW, TZ, fresh).date, "2026-12-13");
  assert.equal(cardFields("Yoga every day 8am", NOW, TZ, fresh).date, "2026-12-14");
  assert.equal(cardFields("Lauf jeden Sonntag 8:00", NOW, TZ, fresh).date, "2026-12-20");
  assert.equal(cardFields("Lauf jeden Sonntag 20:00", NOW, TZ, fresh).date, "2026-12-13");
  const byHand = cardFields("Yoga every day", NOW, TZ, { ...fresh, touched: { ...noTouched(), date: true }, current: { date: "2027-01-02", time: "", place: "" } });
  assert.equal(byHand.date, "2027-01-02", "a day set by hand stays");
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
