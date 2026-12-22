import assert from "node:assert/strict";
import test from "node:test";
import { parsePlanText } from "../public/js/plans/plan-parse.js";
import { INVITE_CARD_COPY } from "../public/js/plans/invite-card-copy.js";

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
  assert.deepEqual(spans.map((s: { kind: string }) => s.kind), ["title", "date", "time", "place"]);
  assert.equal(text.slice(spans[0].start, spans[0].end), "tacos");
  assert.equal(text.slice(spans[1].start, spans[1].end), "tomorrow");
});

type Span = { kind: string; start: number; end: number };
const spanTexts = (text: string, people: unknown[] = []) => parsePlanText(text, NOW, TZ, people as never).spans.map((s: Span) => [s.kind, text.slice(s.start, s.end)]);
/** The date, time and place spans only: the title span is checked on its own. */
const fieldSpans = (text: string) => spanTexts(text).filter(([kind]) => kind !== "title");

test("place sentences: title, day, time, place and spans", () => {
  assert.deepEqual(pick("Kino: Dune 3 Freitag 20 Uhr im Delphi"), { title: "Kino: Dune 3", date: "2026-12-18", time: "20:00", place: "Delphi" });
  assert.deepEqual(fieldSpans("Kino: Dune 3 Freitag 20 Uhr im Delphi"), [["date", "Freitag"], ["time", "20 Uhr"], ["place", "im Delphi"]]);
  assert.deepEqual(fieldSpans("tacos tomorrow 7 at luigi's"), [["date", "tomorrow"], ["time", " 7"], ["place", "at luigi's"]]);
  assert.deepEqual(pick("Pizza am Samstag um 19 bei Mario"), { title: "Pizza", date: "2026-12-19", time: "19:00", place: "Mario" });
  assert.deepEqual(fieldSpans("Pizza am Samstag um 19 bei Mario"), [["date", "am Samstag"], ["time", "um 19"], ["place", "bei Mario"]]);
  assert.deepEqual(pick("Bowling next friday at 8pm in der Kegelbahn"), { title: "Bowling", date: "2026-12-18", time: "20:00", place: "Kegelbahn" });
  assert.deepEqual(fieldSpans("Bowling next friday at 8pm in der Kegelbahn"), [["date", "next friday"], ["time", "at 8pm"], ["place", "in der Kegelbahn"]]);
  assert.equal(parse("tacos tomorrow").spans.some((s: { kind: string }) => s.kind === "place"), false);
});

const FRIENDS = [{ id: "u-max", name: "Max Muster" }, { id: "u-tim", name: "Tim" }, { id: "u-tina", name: "Tina Turner" }];
const full = (text: string) => parsePlanText(text, NOW, TZ, FRIENDS);

test("the plan placeholder fills every field including the public audience", () => {
  const text = INVITE_CARD_COPY.placeholder;
  const read = full(text);
  assert.deepEqual(
    { title: read.title, date: read.date, time: read.time, place: read.place, repeat: read.repeat, description: read.description, link: read.link, who: read.who, unmatched: read.unmatched },
    { title: "Tacos", date: "2026-12-16", time: "19:00", place: "Amanda's", repeat: "weekly", description: "I will make the invite.", link: "https://tacos.example/invite", who: [], unmatched: [] },
  );
  assert.deepEqual(spanTexts(text, FRIENDS).map(([kind]) => kind), ["title", "repeat", "time", "place", "description", "link", "who"]);
  assert.equal(text.slice(read.spans.at(-1).start, read.spans.at(-1).end), "invite everyone");
  assert.equal(full("Tacos at Amanda’s. Bring napkins").place, "Amanda’s");
  assert.deepEqual(spanTexts("Tacos. INVITE EVERYONE").filter(([kind]) => kind === "who"), [["who", "INVITE EVERYONE"]]);
  assert.equal(full("Tacos. Please don't invite everyone").description, "Please don't invite everyone");
});

test("a repeat is read together with its day and time, in English and German", () => {
  const en = full("Tacos every tuesday 7pm at luigis");
  assert.deepEqual({ title: en.title, date: en.date, time: en.time, place: en.place, repeat: en.repeat }, { title: "Tacos", date: "2026-12-15", time: "19:00", place: "luigis", repeat: "weekly" });
  assert.deepEqual(spanTexts("Tacos every tuesday 7pm at luigis").map(([kind]) => kind), ["title", "repeat", "time", "place"]);
  assert.equal(spanTexts("Tacos every tuesday 7pm at luigis")[1][1], "every tuesday");
  const de = full("Pizza jeden Dienstag 19 Uhr bei Mario");
  assert.deepEqual({ title: de.title, date: de.date, time: de.time, place: de.place, repeat: de.repeat }, { title: "Pizza", date: "2026-12-15", time: "19:00", place: "Mario", repeat: "weekly" });
  assert.equal(full("Lauf jeden Sonntag").date, "2026-12-13", "today is a Sunday");
});

test("every day and weekly words give a repeat with no day of their own", () => {
  for (const [text, repeat] of [["Yoga every day 7pm", "daily"], ["Yoga täglich 19 Uhr", "daily"], ["Yoga jeden Tag", "daily"], ["Yoga daily", "daily"], ["Chor weekly", "weekly"], ["Chor jede Woche", "weekly"]]) {
    const read = full(text);
    assert.equal(read.repeat, repeat, text);
    assert.equal(read.date, "", `${text} has no day of its own`);
    assert.ok(read.title.length >= 3 && !/every|jeden|jede|daily|weekly|täglich/i.test(read.title), `${text}: title ${read.title}`);
  }
  assert.equal(full("Yoga every day 7pm").time, "19:00");
  assert.equal(full("Yoga täglich 19 Uhr").time, "19:00");
});

test("a repeat that a different day contradicts is shown but not read as a repeat", () => {
  const read = full("Tacos every tuesday tomorrow");
  assert.equal(read.repeat, "");
  assert.equal(read.date, "2026-12-14");
  assert.ok(read.spans.some((s: Span) => s.kind === "repeat"));
  assert.equal(full("Tacos every monday tomorrow").repeat, "weekly", "tomorrow is a Monday");
});

test("a link is read as a span and a value", () => {
  const read = full("Tacos tomorrow https://luigis.example/menu?a=1,");
  assert.equal(read.link, "https://luigis.example/menu?a=1");
  assert.equal(read.title, "Tacos");
  assert.deepEqual(spanTexts("Tacos www.luigis.example.").filter(([kind]) => kind === "link"), [["link", "www.luigis.example"]]);
  assert.equal(full("Tacos www.luigis.example.").link, "https://www.luigis.example");
  assert.equal(full("Tacos").link, "");
  assert.equal(full("Tacos https://x.example/at/7pm").time, "", "a time inside a link is not read");
});

test("with and mit name circle friends", () => {
  const en = full("Tacos tomorrow with max, tim");
  assert.deepEqual(en.who.map((p: { id: string }) => p.id), ["u-max", "u-tim"]);
  assert.equal(en.title, "Tacos");
  assert.deepEqual(spanTexts("Tacos tomorrow with max, tim", FRIENDS).filter(([kind]) => kind === "who"), [["who", "with max, tim"]]);
  assert.deepEqual(full("Pizza mit Tim und Tina Turner um 19").who.map((p: { id: string }) => p.id), ["u-tim", "u-tina"]);
  assert.equal(full("Pizza mit Tim und Tina Turner um 19").time, "19:00");
  assert.deepEqual(full("Tacos with Max Muster & Tim at luigis").who.map((p: { id: string }) => p.id), ["u-max", "u-tim"]);
  assert.equal(full("Tacos with Max Muster & Tim at luigis").place, "luigis");
  assert.deepEqual(full("Tacos with Nobody").who, []);
  assert.equal(full("Tacos with Nobody").title, "Tacos", "a with-phrase is never part of the title");
  assert.deepEqual(full("Tacos with Nobody").unmatched, ["Nobody"]);
  assert.deepEqual(parse("Tacos with max").who, [], "no friends, no names");
  assert.deepEqual(full("Tacos with Tina").who.map((p: { id: string }) => p.id), ["u-tina"], "a unique first name is enough");
});

test("an ambiguous first name needs the full name", () => {
  const twins = [{ id: "a", name: "Max Muster" }, { id: "b", name: "Max Meier" }];
  assert.deepEqual(parsePlanText("Tacos with max", NOW, TZ, twins).who, []);
  assert.deepEqual(parsePlanText("Tacos with max meier", NOW, TZ, twins).who.map((p: { id: string }) => p.id), ["b"]);
});

test("text after the main sentence is the description, minus the other fields", () => {
  const read = full("Tacos tomorrow 7 at luigis. Bring cash and an appetite");
  assert.deepEqual({ title: read.title, place: read.place, description: read.description }, { title: "Tacos", place: "luigis", description: "Bring cash and an appetite" });
  assert.deepEqual(spanTexts("Tacos tomorrow 7 at luigis. Bring cash").pop(), ["description", "Bring cash"]);
  assert.equal(full("Kino heute 20 Uhr; Treffpunkt Kasse").description, "Treffpunkt Kasse");
  const mixed = full("Tacos at luigis. Menu https://luigis.example with max");
  assert.deepEqual({ place: mixed.place, link: mixed.link, who: mixed.who.length, description: mixed.description }, { place: "luigis", link: "https://luigis.example", who: 1, description: "Menu" });
});

test("the full example: title, when and repeat, place, link, who and no description", () => {
  const text = "Tacos every tuesday 7pm at luigis. https://luigis.example/x with max, tim";
  const read = full(text);
  assert.deepEqual(
    { title: read.title, date: read.date, time: read.time, repeat: read.repeat, place: read.place, link: read.link, who: read.who.map((p: { id: string }) => p.id), description: read.description },
    { title: "Tacos", date: "2026-12-15", time: "19:00", repeat: "weekly", place: "luigis", link: "https://luigis.example/x", who: ["u-max", "u-tim"], description: "" },
  );
  assert.deepEqual(spanTexts(text, FRIENDS).map(([kind]) => kind), ["title", "repeat", "time", "place", "link", "who"]);
});

test("a with-phrase is its own who span, friends or not, and never part of the description", () => {
  const text = "Tacos every tuesday 7pm at luigis. Bring cash https://luigis.example/menu with max, tim";
  const none = parsePlanText(text, NOW, TZ, []);
  const spans = none.spans.map((s: Span) => [s.kind, text.slice(s.start, s.end)]);
  assert.deepEqual(spans.filter(([kind]: string[]) => kind === "who"), [["who", "with max, tim"]]);
  assert.deepEqual(spans.filter(([kind]: string[]) => kind === "description"), [["description", "Bring cash"]]);
  assert.deepEqual({ description: none.description, who: none.who, unmatched: none.unmatched, link: none.link, place: none.place, title: none.title }, { description: "Bring cash", who: [], unmatched: ["max", "tim"], link: "https://luigis.example/menu", place: "luigis", title: "Tacos" });
});

test("a partly matched with-phrase invites the friends and lists the rest as unmatched", () => {
  const read = parsePlanText("Tacos tomorrow with max, zed", NOW, TZ, [{ id: "u-max", name: "Max" }]);
  assert.deepEqual(read.who.map((p: { id: string }) => p.id), ["u-max"]);
  assert.deepEqual(read.unmatched, ["zed"]);
  assert.equal(read.title, "Tacos");
});

test("German mit and and-joined names, with the names ending at the next field", () => {
  const read = parsePlanText("Pizza mit Max und Tim um 19", NOW, TZ, []);
  assert.deepEqual(read.unmatched, ["Max", "Tim"]);
  assert.equal(read.time, "19:00");
  assert.equal(read.title, "Pizza");
  assert.deepEqual(parsePlanText("Essen with ben, clara", NOW, TZ, []).unmatched, ["ben", "clara"]);
});

test("a short word before a full stop, or a number, is not a sentence end", () => {
  assert.equal(full("Sa. 20 Uhr Kino").description, "");
  assert.equal(full("Kino am 18.12. um 20 Uhr").description, "");
  assert.equal(full("Kino am 18.12. um 20 Uhr").date, "2026-12-18");
  assert.equal(full("Kino. ").description, "");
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

test("with everyone / with the team is not a list of unknown names", () => {
  for (const text of ["Bagels for lunch with everyone??", "Dinner with the team"]) {
    const out = parse(text);
    assert.deepEqual(out.unmatched, []);
    assert.equal(out.spans.some((s) => s.kind === "who"), false);
    assert.ok(out.title.includes("with"));
  }
});

test("one lowercase word after with stays in the title, a capitalised name or a list is people", () => {
  assert.equal(parse("Movie night with drinks").title, "Movie night with drinks");
  assert.deepEqual(parse("Movie night with drinks").unmatched, []);
  assert.deepEqual(parse("Coffee with Sarah").unmatched, ["Sarah"]);
  assert.deepEqual(parse("Tacos with max, tim").unmatched, ["max", "tim"]);
  const friend = [{ id: "m", name: "Max" }];
  const hit = parsePlanText("Tacos tomorrow 7pm with max", NOW, TZ, friend);
  assert.deepEqual(hit.who.map((p) => p.name), ["Max"], "with max is a who span when max is a friend");
  assert.equal(hit.title, "Tacos");
  assert.ok(hit.spans.some((sp) => sp.kind === "who" && "Tacos tomorrow 7pm with max".slice(sp.start, sp.end) === "with max"));
});

const spanText = (text: string, kind: string) => parse(text).spans.filter((s) => s.kind === kind).map((s) => text.slice(s.start, s.end));

test("a later sentence is details, a standalone street is the place", () => {
  const text = "Tacos tomorrow 7pm. Description. Augustenstr.";
  const out = parse(text);
  assert.deepEqual({ title: out.title, date: out.date, time: out.time, description: out.description, place: out.place },
    { title: "Tacos", date: "2026-12-14", time: "19:00", description: "Description", place: "Augustenstr." });
  assert.deepEqual(spanText(text, "description"), ["Description"]);
  assert.deepEqual(spanText(text, "place"), ["Augustenstr."]);
  assert.deepEqual(spanText(text, "title"), ["Tacos"]);
});

test("street variants: ss, house numbers, German, English", () => {
  assert.equal(parse("Tacos tomorrow 7pm. Augustenstraße 12").place, "Augustenstraße 12");
  const de = parse("Tacos morgen 19 Uhr. Beschreibung. Augustenstr. 12");
  assert.deepEqual({ title: de.title, time: de.time, description: de.description, place: de.place }, { title: "Tacos", time: "19:00", description: "Beschreibung", place: "Augustenstr. 12" });
  assert.equal(parse("Tacos tomorrow 7pm. 5 Main Street").place, "5 Main Street");
  assert.equal(parse("Tacos tomorrow 7pm. Baker St.").place, "Baker St.");
});

test("a street followed by a link keeps the place and the link", () => {
  const out = parse("Tacos tomorrow 7pm. Description. Augustenstr. https://example.com");
  assert.equal(out.place, "Augustenstr.");
  assert.equal(out.link, "https://example.com");
  assert.equal(out.description, "Description");
  assert.equal(out.title, "Tacos");
});

test("a later sentence that is no place stays details, and an explicit place wins", () => {
  const out = parse("Tacos tomorrow 7pm. Bring your own cup. Please be on time.");
  assert.equal(out.place, "");
  assert.equal(out.description, "Bring your own cup Please be on time.");
  const at = parse("Tacos tomorrow 7pm at Luigi. Augustenstr.");
  assert.equal(at.place, "Luigi");
  assert.equal(at.description, "Augustenstr.");
});

test("a word ending in ster is no abbreviation, so its full stop still ends the sentence", () => {
  const text = "Pizza. Meet at the monster. Bring cash";
  assert.deepEqual(spanText(text, "description"), ["Meet at the monster", "Bring cash"]);
});

test("in marks the place as a whole word", () => {
  assert.deepEqual(pick("dinner tomorrow 7 in Stuttgart"), { title: "dinner", date: "2026-12-14", time: "19:00", place: "Stuttgart" });
  assert.equal(parse("Dinner IN Berlin").place, "Berlin");
  assert.equal(parse("Essen in der Altstadt").place, "Altstadt");
  assert.equal(parse("Essen in der Altstadt").title, "Essen");
  assert.equal(parse("training in 2 hours").place, "", "in plus a number is no place");
  assert.equal(parse("winning at luigis").place, "luigis");
});

test("quotes set the title in every style", () => {
  const want = { title: "tacos night", date: "2026-12-14", time: "19:00", place: "luigis" };
  for (const [open, close] of [["\"", "\""], ["\u201e", "\u201c"], ["\u201e", "\""], ["\u201c", "\u201d"], ["'", "'"]]) {
    assert.deepEqual(pick(`${open}tacos night${close} tomorrow 7 at luigis`), want, open + close);
  }
  assert.equal(parse("\"tacos night\" tomorrow 7 at luigis").description, "");
});

test("words outside the quotes go into the description, markers inside stay in the title", () => {
  const out = parse("dinner \"tacos night\" tomorrow 7 at luigis");
  assert.equal(out.title, "tacos night");
  assert.equal(out.description, "dinner");
  assert.equal(parse("\"lunch in town at 7\" tomorrow").title, "lunch in town at 7");
  assert.equal(parse("\"lunch in town at 7\" tomorrow").place, "");
  assert.equal(parse("\"lunch in town\" at luigis").place, "luigis");
});

test("an apostrophe is no quote", () => {
  assert.deepEqual(pick("tacos tomorrow 7 at luigi's"), { title: "tacos", date: "2026-12-14", time: "19:00", place: "luigi's" });
  assert.equal(parse("luigi's pizza tomorrow").title, "luigi's pizza");
  assert.equal(parse("dinner at luigi's and joe's").place, "luigi's and joe's");
});

test("the first line break starts the description", () => {
  const out = parse("tacos tomorrow 7 at luigis\nBring cash\nand a jacket");
  assert.deepEqual({ title: out.title, place: out.place, time: out.time }, { title: "tacos", place: "luigis", time: "19:00" });
  assert.equal(out.description, "Bring cash\nand a jacket");
  assert.equal(out.spans.at(-1)!.kind, "description");
  assert.equal(parse("tacos\n").description, "");
  assert.equal(parse("tacos\r\nsee you at 8").description, "see you at 8");
  assert.equal(parse("tacos\nsee you at 8").time, "", "the second line is no time");
});

test("quotes, in and a description together", () => {
  const out = parse("\"tacos night\" tomorrow 7 in Stuttgart\nBring cash");
  assert.deepEqual({ title: out.title, place: out.place, description: out.description }, { title: "tacos night", place: "Stuttgart", description: "Bring cash" });
});
