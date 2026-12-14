import assert from "node:assert/strict";
import test from "node:test";
import { parsePlanText } from "../public/js/plans/plan-parse.js";

const NOW = Date.parse("2026-12-13T12:00:00Z"); // Sunday 13 Dec 2026, 13:00 in Berlin
const TZ = "Europe/Berlin";
const parse = (text: string) => parsePlanText(text, NOW, TZ);
const pick = (text: string) => {
  const { title, date, time, place } = parse(text);
  return { title, date, time, place };
};

test("tacos tomorrow 7 at luigi's", () => {
  assert.deepEqual(pick("tacos tomorrow 7 at luigi's"), { title: "tacos", date: "2026-12-14", time: "19:00", place: "luigi's" });
});

test("English day words", () => {
  assert.equal(parse("lunch today").date, "2026-12-13");
  assert.equal(parse("Drinks TONIGHT").date, "2026-12-13");
  assert.equal(parse("Drinks TONIGHT").title, "Drinks");
  assert.equal(parse("run Tomorrow").date, "2026-12-14");
  assert.equal(parse("brunch day after tomorrow").date, "2026-12-15");
  assert.equal(parse("brunch day after tomorrow").title, "brunch");
});

test("German day words", () => {
  assert.equal(parse("Mittag heute").date, "2026-12-13");
  assert.equal(parse("Essen heute abend").date, "2026-12-13");
  assert.equal(parse("Essen heute abend").title, "Essen");
  assert.equal(parse("Kaffee morgen").date, "2026-12-14");
  assert.equal(parse("Kaffee übermorgen").date, "2026-12-15");
  assert.equal(parse("Kaffee UEBERMORGEN").date, "2026-12-15");
});

test("weekday names mean the next such day, today included", () => {
  assert.equal(parse("movie friday").date, "2026-12-18");
  assert.equal(parse("movie on friday").date, "2026-12-18");
  assert.equal(parse("movie sunday").date, "2026-12-13", "today is a Sunday");
  assert.equal(parse("movie next sunday").date, "2026-12-20", "next skips today");
  assert.equal(parse("movie next friday").date, "2026-12-18");
  assert.equal(parse("Kino am Freitag").date, "2026-12-18");
  assert.equal(parse("Kino Montag").date, "2026-12-14");
  assert.equal(parse("Kino Sonntag").date, "2026-12-13");
});

test("short weekday forms need care", () => {
  assert.equal(parse("movie on fri").date, "2026-12-18");
  assert.equal(parse("Kino am fr").date, "2026-12-18");
  assert.equal(parse("Kino mo 20 Uhr").date, "2026-12-14");
  assert.equal(parse("Kino mo 20 Uhr").time, "20:00");
  assert.equal(parse("Kino mo 20 Uhr").title, "Kino");
  for (const text of ["so what", "do it now", "mi casa", "we sat down", "sun cream", "mo money"]) {
    assert.equal(parse(text).date, "", text);
  }
});

test("dates like 24.12.", () => {
  assert.equal(parse("dinner 24.12.").date, "2026-12-24");
  assert.equal(parse("dinner 24.12").date, "2026-12-24");
  assert.equal(parse("dinner am 24.12. 19 Uhr").date, "2026-12-24");
  assert.equal(parse("dinner 24.12.").title, "dinner");
  assert.equal(parse("party 5.1.").date, "2027-01-05", "a day already past this year rolls to next year");
  assert.equal(parse("party 13.12.").date, "2026-12-13");
});

test("past dates never come out", () => {
  assert.equal(parse("party 1.1.2020").date, "");
  assert.equal(parse("party 5.12.2026").date, "");
});

test("times", () => {
  assert.equal(parse("tacos tomorrow 7").time, "19:00");
  assert.equal(parse("tacos tomorrow 11").time, "23:00");
  assert.equal(parse("tacos tomorrow 12").time, "12:00");
  assert.equal(parse("tacos tomorrow 19:30").time, "19:30");
  assert.equal(parse("tacos tomorrow 7:30").time, "07:30");
  assert.equal(parse("tacos tomorrow 7pm").time, "19:00");
  assert.equal(parse("tacos tomorrow 7 pm").time, "19:00");
  assert.equal(parse("tacos tomorrow 7am").time, "07:00");
  assert.equal(parse("tacos tomorrow 12am").time, "00:00");
  assert.equal(parse("tacos tomorrow 12pm").time, "12:00");
  assert.equal(parse("tacos tomorrow 7:15 PM").time, "19:15");
  assert.equal(parse("Essen morgen 19 Uhr").time, "19:00");
  assert.equal(parse("Essen morgen 19.30 Uhr").time, "19:30");
  assert.equal(parse("tacos at 8").time, "20:00");
  assert.equal(parse("Essen um 8").time, "20:00");
  assert.equal(parse("Essen um 8").title, "Essen");
  assert.equal(parse("tacos at 8").title, "tacos");
});

test("a bare number without a day word or at/um is not a time", () => {
  assert.equal(parse("table for 4").time, "");
  assert.equal(parse("table for 4").title, "table for 4");
  assert.equal(parse("level 7").time, "");
});

test("out of range times are ignored", () => {
  assert.equal(parse("tacos tomorrow 25:00").time, "");
  assert.equal(parse("tacos 13pm tomorrow").time, "");
});

test("places", () => {
  assert.equal(parse("tacos at luigi's").place, "luigi's");
  assert.equal(parse("tacos @ Luigi's Pizza").place, "Luigi's Pizza");
  assert.equal(parse("Kino im Delphi").place, "Delphi");
  assert.equal(parse("Essen in der Pizzeria Roma").place, "Pizzeria Roma");
  assert.equal(parse("Kaffee bei Anna").place, "Anna");
  assert.equal(parse("tacos at luigi's").title, "tacos");
  assert.equal(parse("tacos at 7").place, "", "a time after at is not a place");
  assert.equal(parse("tacos at luigi's tomorrow 7").place, "luigi's", "a day and time after the place still count");
  assert.equal(parse("tacos at luigi's tomorrow 7").date, "2026-12-14");
  assert.equal(parse("tacos at luigi's tomorrow 7").time, "19:00");
});

test("Kino Freitag 20 Uhr im Delphi", () => {
  assert.deepEqual(pick("Kino Freitag 20 Uhr im Delphi"), { title: "Kino", date: "2026-12-18", time: "20:00", place: "Delphi" });
});

test("the title keeps the user's casing and loses dangling connectors", () => {
  assert.equal(parse("Taco NIGHT on friday").title, "Taco NIGHT");
  assert.equal(parse("Pizza am Freitag").title, "Pizza");
  assert.equal(parse("Pizza tomorrow at 7 at Luigi's").title, "Pizza");
  assert.equal(parse("  Board games  ").title, "Board games");
});

test("no match leaves the whole text as the title", () => {
  assert.deepEqual(pick("rooftop drinks"), { title: "rooftop drinks", date: "", time: "", place: "" });
  assert.deepEqual(pick(""), { title: "", date: "", time: "", place: "" });
  assert.deepEqual(pick("   "), { title: "", date: "", time: "", place: "" });
});

test("only a day, only a time", () => {
  assert.deepEqual(pick("tomorrow"), { title: "", date: "2026-12-14", time: "", place: "" });
  assert.deepEqual(pick("at 7pm"), { title: "", date: "", time: "19:00", place: "" });
});

test("spans point at the matched words", () => {
  const text = "tacos tomorrow 7 at luigi's";
  const { spans } = parse(text);
  assert.deepEqual(spans.map((s: { kind: string }) => s.kind), ["date", "time", "place"]);
  assert.equal(text.slice(spans[0].start, spans[0].end), "tomorrow");
});

const spanTexts = (text: string) => parse(text).spans.map((s: { kind: string; start: number; end: number }) => [s.kind, text.slice(s.start, s.end)]);

test("place sentences: title, day, time, place and spans", () => {
  assert.deepEqual(pick("Kino: Dune 3 Freitag 20 Uhr im Delphi"), { title: "Kino: Dune 3", date: "2026-12-18", time: "20:00", place: "Delphi" });
  assert.deepEqual(spanTexts("Kino: Dune 3 Freitag 20 Uhr im Delphi"), [["date", "Freitag"], ["time", "20 Uhr"], ["place", "im Delphi"]]);
  assert.deepEqual(spanTexts("tacos tomorrow 7 at luigi's"), [["date", "tomorrow"], ["time", " 7"], ["place", "at luigi's"]]);
  assert.deepEqual(pick("Pizza am Samstag um 19 bei Mario"), { title: "Pizza", date: "2026-12-19", time: "19:00", place: "Mario" });
  assert.deepEqual(spanTexts("Pizza am Samstag um 19 bei Mario"), [["date", "am Samstag"], ["time", "um 19"], ["place", "bei Mario"]]);
  assert.deepEqual(pick("Bowling next friday at 8pm in der Kegelbahn"), { title: "Bowling", date: "2026-12-18", time: "20:00", place: "Kegelbahn" });
  assert.deepEqual(spanTexts("Bowling next friday at 8pm in der Kegelbahn"), [["date", "next friday"], ["time", "at 8pm"], ["place", "in der Kegelbahn"]]);
  assert.equal(parse("tacos tomorrow").spans.some((s: { kind: string }) => s.kind === "place"), false);
});

test("the input is never thrown on", () => {
  const odd: unknown[] = [undefined, null, 0, 42, {}, [], "\u0000", "💥", "a".repeat(10000), "@", " at ", "at at at", "99.99.99", "::", "24:", "9999999999 pm"];
  for (const value of odd) {
    assert.doesNotThrow(() => parsePlanText(value as string, NOW, TZ));
    assert.equal(typeof parsePlanText(value as string, NOW, TZ).title, "string");
  }
  assert.doesNotThrow(() => parsePlanText("tomorrow", NOW, "Not/AZone"));
  assert.equal(parsePlanText("tomorrow", NOW, "Not/AZone").date.length, 10);
});

test("the day follows the zone", () => {
  const lateUtc = Date.parse("2026-12-13T23:30:00Z"); // already Monday 14th in Berlin
  assert.equal(parsePlanText("x today", lateUtc, "Europe/Berlin").date, "2026-12-14");
  assert.equal(parsePlanText("x today", lateUtc, "America/New_York").date, "2026-12-13");
});
