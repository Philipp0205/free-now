import assert from "node:assert/strict";
import test from "node:test";
import { PLAN_SUMMARY_COPY } from "../public/js/plans/plan-summary-copy.js";
import { planSummary, timeText } from "../public/js/plans/plan-summary.js";

const TODAY = "2026-12-08";
const base = { note: "Tacos", date: "2026-12-12", today: TODAY, time: "", endTime: "", endDay: "" };

test("the summary reads name, short date, then the time", () => {
  assert.deepEqual(planSummary({ ...base, time: "19:00", endTime: "21:00" }), { name: "Tacos", rest: "Sat 12 Dec · 19:00–21:00" });
  assert.deepEqual(planSummary({ ...base, time: "19:00" }), { name: "Tacos", rest: "Sat 12 Dec · 19:00" });
});

test("a plan without a time says Any time", () => {
  assert.equal(planSummary(base).rest, `Sat 12 Dec · ${PLAN_SUMMARY_COPY.anyTime}`);
  assert.equal(timeText({ time: "", endTime: "21:00", endDay: "", today: TODAY }), "Any time");
});

test("an empty or blank name comes back empty, so the row can show its muted hint", () => {
  assert.equal(planSummary({ ...base, note: "" }).name, "");
  assert.equal(planSummary({ ...base, note: "   " }).name, "");
  assert.equal(planSummary({ ...base, note: undefined as unknown as string }).name, "");
  assert.equal(planSummary({ ...base, note: "  Tacos " }).name, "Tacos");
});

test("an end on another day names that day", () => {
  assert.equal(timeText({ time: "19:00", endTime: "02:00", endDay: "2026-12-13", today: TODAY }), "19:00–Sun 13 Dec 02:00");
  assert.equal(planSummary({ ...base, time: "19:00", endTime: "02:00", endDay: "2026-12-13" }).rest, "Sat 12 Dec · 19:00–Sun 13 Dec 02:00");
});

test("a date in another year carries the year, and a missing date leaves only the time", () => {
  assert.equal(planSummary({ ...base, date: "2027-01-02" }).rest, "Sat 2 Jan 2027 · Any time");
  assert.equal(planSummary({ ...base, date: "", time: "19:00" }).rest, "19:00");
});
