import assert from "node:assert/strict";
import test from "node:test";
import { migrateRecurrenceRules, openDb } from "../../src/db.js";
import { anchorRule, firstOccurrence, nextEndsAt, nextOccurrence, parseStoredRule, readRecurrence, type RepeatRule } from "../../src/lib/recurrence.js";
import { clockLabel, zonedDateTime } from "../../src/lib/time.js";

const TZ = "Europe/Berlin";

/** The next `n` occurrences from the first one. */
function run(rule: RepeatRule, n: number): string[] {
  const out: string[] = [];
  let date = firstOccurrence(rule);
  while (date && out.length < n) {
    out.push(date);
    date = nextOccurrence(rule, date);
  }
  return out;
}

test("daily every 3 days", () => {
  const rule: RepeatRule = { freq: "daily", interval: 3, start: "2026-06-01" };
  assert.deepEqual(run(rule, 4), ["2026-06-01", "2026-06-04", "2026-06-07", "2026-06-10"]);
  assert.equal(nextOccurrence(rule, "2026-06-02"), "2026-06-04");
});

test("weekly Mon and Thu every 2 weeks, weeks start on Monday", () => {
  // 2026-06-04 is a Thursday: its week holds Mon 1 June (before start, skipped) and Thu 4 June.
  const rule: RepeatRule = { freq: "weekly", interval: 2, start: "2026-06-04", byDay: [1, 4] };
  assert.deepEqual(run(rule, 5), ["2026-06-04", "2026-06-15", "2026-06-18", "2026-06-29", "2026-07-02"]);
  assert.equal(firstOccurrence({ freq: "weekly", interval: 1, start: "2026-06-03", byDay: [1] }), "2026-06-08");
  // Sunday belongs to the week that began on the Monday before it.
  assert.deepEqual(run({ freq: "weekly", interval: 2, start: "2026-06-07", byDay: [0, 1] }, 3), ["2026-06-07", "2026-06-15", "2026-06-21"]);
});

test("monthly on the 31st falls back to the last day without drifting", () => {
  const rule: RepeatRule = { freq: "monthly", interval: 1, start: "2027-01-31", monthDay: 31 };
  assert.deepEqual(run(rule, 4), ["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"]);
  assert.deepEqual(run({ ...rule, start: "2028-01-31" }, 3), ["2028-01-31", "2028-02-29", "2028-03-31"]);
});

test("monthly on the 2nd Monday and the last Friday", () => {
  const second: RepeatRule = { freq: "monthly", interval: 1, start: "2026-06-01", nth: 2, weekday: 1 };
  assert.deepEqual(run(second, 3), ["2026-06-08", "2026-07-13", "2026-08-10"]);
  const last: RepeatRule = { freq: "monthly", interval: 1, start: "2026-06-01", nth: -1, weekday: 5 };
  assert.deepEqual(run(last, 3), ["2026-06-26", "2026-07-31", "2026-08-28"]);
  const every2: RepeatRule = { freq: "monthly", interval: 2, start: "2026-06-01", nth: 1, weekday: 3 };
  assert.deepEqual(run(every2, 3), ["2026-06-03", "2026-08-05", "2026-10-07"]);
});

test("until is inclusive and count is used up", () => {
  const until: RepeatRule = { freq: "daily", interval: 1, start: "2026-06-01", until: "2026-06-03" };
  assert.deepEqual(run(until, 10), ["2026-06-01", "2026-06-02", "2026-06-03"]);
  assert.equal(nextOccurrence(until, "2026-06-03"), null);
  const count: RepeatRule = { freq: "weekly", interval: 1, start: "2026-06-01", byDay: [1], count: 2 };
  assert.deepEqual(run(count, 10), ["2026-06-01", "2026-06-08"]);
  assert.equal(nextOccurrence(count, "2026-06-08"), null);
  assert.equal(firstOccurrence({ ...until, start: "2026-06-04" }), null);
});

test("an interval across the year end", () => {
  const rule: RepeatRule = { freq: "weekly", interval: 2, start: "2026-12-21", byDay: [1] };
  assert.deepEqual(run(rule, 3), ["2026-12-21", "2027-01-04", "2027-01-18"]);
  const month: RepeatRule = { freq: "monthly", interval: 3, start: "2026-11-15", monthDay: 15 };
  assert.deepEqual(run(month, 3), ["2026-11-15", "2027-02-15", "2027-05-15"]);
});

test("a DST weekend keeps the date and the local clock", () => {
  const spring: RepeatRule = { freq: "weekly", interval: 1, start: "2026-03-22", byDay: [0] };
  assert.equal(nextOccurrence(spring, "2026-03-22"), "2026-03-29");
  const end = nextEndsAt(zonedDateTime("2026-03-22", "17:00", TZ), "2026-03-22", "2026-03-29", "15:00", TZ);
  assert.equal(clockLabel(end as number, TZ), "17:00");
  const autumn: RepeatRule = { freq: "weekly", interval: 1, start: "2026-10-18", byDay: [0] };
  assert.equal(nextOccurrence(autumn, "2026-10-18"), "2026-10-25");
  const fall = nextEndsAt(zonedDateTime("2026-10-18", "17:00", TZ), "2026-10-18", "2026-10-25", "15:00", TZ);
  assert.equal(clockLabel(fall as number, TZ), "17:00");
  assert.equal(nextEndsAt(null, "2026-10-18", "2026-10-25", "15:00", TZ), null);
});

test("anchorRule snaps the date forward to the first occurrence", () => {
  // 2026-06-03 is a Wednesday.
  const monday: RepeatRule = { freq: "weekly", interval: 1, start: "2026-06-03", byDay: [1] };
  assert.deepEqual(anchorRule(monday, "2026-06-03"), { rule: { ...monday, start: "2026-06-08" }, date: "2026-06-08" });
  const everyOther: RepeatRule = { freq: "weekly", interval: 2, start: "2026-06-03", byDay: [1] };
  const anchored = anchorRule(everyOther, "2026-06-03");
  assert.equal(anchored.date, "2026-06-08", "every 2 weeks on Mon from a Wednesday starts next Monday");
  assert.equal(nextOccurrence(anchored.rule, anchored.date), "2026-06-22");
  assert.throws(() => anchorRule({ freq: "daily", interval: 1, start: "2026-06-03", until: "2026-06-01" }, "2026-06-03"), /ends before/);
});

test("readRecurrence: off values, legacy tokens, rule objects and strict errors", () => {
  assert.equal(readRecurrence(undefined), undefined);
  for (const off of [null, "never", ""]) assert.equal(readRecurrence(off), null);
  assert.deepEqual(readRecurrence("weekly", "2026-06-03"), { freq: "weekly", interval: 1, start: "2026-06-03", byDay: [3] });
  assert.deepEqual(readRecurrence("biweekly", "2026-06-03"), { freq: "weekly", interval: 2, start: "2026-06-03", byDay: [3] });
  assert.deepEqual(readRecurrence("monthly", "2026-06-17"), { freq: "monthly", interval: 1, start: "2026-06-17", monthDay: 17 });
  assert.deepEqual(
    readRecurrence({ freq: "weekly", interval: 2, start: "2026-06-01", byDay: [4, 1, 1], until: "2026-09-01" }),
    { freq: "weekly", interval: 2, start: "2026-06-01", byDay: [1, 4], until: "2026-09-01" },
  );
  const bad: unknown[] = [
    "daily", 7, [], { freq: "yearly", interval: 1 }, { freq: "daily", interval: 0 }, { freq: "daily", interval: 100 },
    { freq: "daily", interval: 1.5 }, { freq: "daily", interval: 1, until: "2026-02-30" },
    { freq: "daily", interval: 1, until: "2026-06-01", count: 3 }, { freq: "daily", interval: 1, count: 1000 },
    { freq: "daily", interval: 1, byDay: [1] }, { freq: "daily", interval: 1, extra: 1 },
    { freq: "weekly", interval: 1 }, { freq: "weekly", interval: 1, byDay: [] }, { freq: "weekly", interval: 1, byDay: [7] },
    { freq: "monthly", interval: 1 }, { freq: "monthly", interval: 1, monthDay: 32 },
    { freq: "monthly", interval: 1, nth: 5, weekday: 1 }, { freq: "monthly", interval: 1, nth: 0, weekday: 1 },
    { freq: "monthly", interval: 1, monthDay: 3, nth: 1, weekday: 1 },
  ];
  for (const value of bad) assert.throws(() => readRecurrence(value), /Repeats must be/, JSON.stringify(value));
});

test("parseStoredRule ignores NULL and text that is not a rule", () => {
  assert.equal(parseStoredRule(null), null);
  assert.equal(parseStoredRule("weekly"), null);
  assert.equal(parseStoredRule("{oops"), null);
  assert.deepEqual(parseStoredRule('{"freq":"daily","interval":2,"start":"2026-06-01"}'), { freq: "daily", interval: 2, start: "2026-06-01" });
});

test("the migration turns legacy tokens into rules, leaves the rest, and is safe to run twice", () => {
  const db = openDb(":memory:");
  db.exec("PRAGMA foreign_keys = OFF");
  const json = '{"freq":"daily","interval":1,"start":"2026-06-01"}';
  const put = db.prepare(
    "INSERT INTO plans (id, circle_id, creator_id, note, for_date, created_at, recurrence, series_day) VALUES (?, 'c', 'u', 'n', ?, 1, ?, ?)",
  );
  put.run("w", "2026-06-03", "weekly", null);
  put.run("b", "2026-06-04", "biweekly", null);
  put.run("m", "2026-02-28", "monthly", 31);
  put.run("m2", "2026-06-17", "monthly", null);
  put.run("j", "2026-06-05", json, null);
  put.run("n", "2026-06-06", null, null);
  const read = () => Object.fromEntries((db.prepare("SELECT id, recurrence FROM plans").all() as Array<{ id: string; recurrence: string | null }>).map((row) => [row.id, row.recurrence]));
  migrateRecurrenceRules(db);
  const once = read();
  migrateRecurrenceRules(db);
  assert.deepEqual(read(), once);
  assert.deepEqual(parseStoredRule(once.w), { freq: "weekly", interval: 1, start: "2026-06-03", byDay: [3] });
  assert.deepEqual(parseStoredRule(once.b), { freq: "weekly", interval: 2, start: "2026-06-04", byDay: [4] });
  assert.deepEqual(parseStoredRule(once.m), { freq: "monthly", interval: 1, start: "2026-02-28", monthDay: 31 });
  assert.deepEqual(parseStoredRule(once.m2), { freq: "monthly", interval: 1, start: "2026-06-17", monthDay: 17 });
  assert.equal(once.j, json);
  assert.equal(once.n, null);
});
