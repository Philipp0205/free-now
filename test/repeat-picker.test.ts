import assert from "node:assert/strict";
import test from "node:test";
import { customLabel, presetLabel, repeatsLine, ruleSummary } from "../public/js/plans/repeat-copy.js";
import { dayFacts, emptyRepeat, panelFromRule, presetRule, repeatFromRule, repeatRule, ruleFromPanel, sameRule } from "../public/js/plans/repeat-rule.js";

test("ruleSummary: the lines the card and the picker show", () => {
  assert.equal(ruleSummary(null), "");
  assert.equal(ruleSummary({ freq: "weekly", interval: 2, start: "2026-03-02", byDay: [1, 4], until: "2026-03-31" }), "Every 2 weeks on Mon, Thu \u00b7 until 31 Mar");
  assert.equal(ruleSummary({ freq: "weekly", interval: 2, start: "2026-03-02", byDay: [1] }), "Every 2 weeks on Mon");
  assert.equal(ruleSummary({ freq: "weekly", interval: 1, start: "2026-03-02", byDay: [0, 6, 1] }), "Every week on Mon, Sat, Sun");
  assert.equal(ruleSummary({ freq: "daily", interval: 1, start: "2026-03-02" }), "Every day");
  assert.equal(ruleSummary({ freq: "daily", interval: 3, start: "2026-03-02" }), "Every 3 days");
  assert.equal(ruleSummary({ freq: "monthly", interval: 1, start: "2026-03-02", monthDay: 31 }), "Monthly on day 31");
  assert.equal(ruleSummary({ freq: "monthly", interval: 2, start: "2026-03-02", monthDay: 5 }), "Every 2 months on day 5");
  assert.equal(ruleSummary({ freq: "monthly", interval: 1, start: "2026-03-02", nth: -1, weekday: 5, count: 5 }), "Every month on the last Fri \u00b7 5 times");
  assert.equal(ruleSummary({ freq: "monthly", interval: 1, start: "2026-03-02", nth: 2, weekday: 1, count: 1 }), "Every month on the 2nd Mon \u00b7 1 time");
  assert.equal(ruleSummary({ freq: "daily", interval: 1, start: "2026-12-02", until: "2027-01-05" }), "Every day \u00b7 until 5 Jan 2027");
  assert.equal(repeatsLine({ freq: "daily", interval: 1, start: "2026-03-02" }), "Every day");
  // The year follows today when given: a rule saved from Dec 29 (start moves to Jan 4) reads the same as its preview.
  const weekly = { freq: "weekly", interval: 2, byDay: [1], until: "2027-02-01" } as const;
  assert.equal(ruleSummary({ ...weekly, start: "2026-12-29" }, "2026-12-27"), "Every 2 weeks on Mon \u00b7 until 1 Feb 2027");
  assert.equal(ruleSummary({ ...weekly, start: "2027-01-04" }, "2026-12-27"), "Every 2 weeks on Mon \u00b7 until 1 Feb 2027");
  assert.equal(ruleSummary({ ...weekly, start: "2027-01-04" }, "2027-01-02"), "Every 2 weeks on Mon \u00b7 until 1 Feb");
  assert.equal(repeatsLine(null), "");
  assert.equal(customLabel({ freq: "daily", interval: 2, start: "2026-03-02" }), "Custom: Every 2 days");
});

test("preset labels follow the date", () => {
  // 2026-06-08 is the 2nd Monday, 2026-06-29 the 5th Monday, 2026-06-26 the 4th Friday.
  assert.deepEqual(dayFacts("2026-06-08"), { weekday: 1, day: 8, nth: 2 });
  assert.equal(dayFacts("2026-06-29").nth, -1);
  const label = (kind: string, date: string) => { const f = dayFacts(date); return presetLabel(kind, f.weekday, f.nth); };
  assert.equal(label("weekly", "2026-06-08"), "Weekly on Monday");
  assert.equal(label("monthly", "2026-06-08"), "Monthly on the 2nd Monday");
  assert.equal(label("monthly", "2026-06-29"), "Monthly on the last Monday");
  assert.equal(label("monthly", "2026-06-26"), "Monthly on the 4th Friday");
  assert.equal(presetLabel("daily"), "Daily");
  assert.equal(presetLabel("never"), "Doesn't repeat");
});

test("drafts: presets follow the date, other rules are custom, and rules are compared without the start", () => {
  const draft = { ...emptyRepeat(), kind: "weekly" };
  assert.deepEqual(repeatRule(draft, "2026-06-08"), { freq: "weekly", interval: 1, start: "2026-06-08", byDay: [1] });
  assert.deepEqual(repeatRule(draft, "2026-06-09"), { freq: "weekly", interval: 1, start: "2026-06-09", byDay: [2] });
  assert.equal(repeatRule(emptyRepeat(), "2026-06-08"), null);
  assert.equal(repeatFromRule(null, "2026-06-08").kind, "never");
  assert.equal(repeatFromRule(presetRule("monthly", "2026-06-08"), "2026-06-08").kind, "monthly");
  const custom = repeatFromRule({ freq: "weekly", interval: 2, start: "2026-06-08", byDay: [1] }, "2026-06-08");
  assert.equal(custom.kind, "custom");
  assert.deepEqual(repeatRule(custom, "2026-06-15"), { freq: "weekly", interval: 2, start: "2026-06-15", byDay: [1] });
  assert.equal(sameRule({ freq: "daily", interval: 1, start: "2026-01-01" }, { freq: "daily", interval: 1, start: "2026-02-02" }), true);
  assert.equal(sameRule(null, null), true);
  assert.equal(sameRule(null, { freq: "daily", interval: 1, start: "2026-01-01" }), false);
});

test("the editor: fields from a rule and back, and invalid fields give no rule", () => {
  const rule = { freq: "weekly", interval: 2, start: "2026-06-08", byDay: [1, 4], until: "2026-09-01" };
  const panel = panelFromRule(rule, "2026-06-08");
  assert.equal(panel.interval, "2");
  assert.equal(panel.endMode, "until");
  assert.deepEqual(ruleFromPanel(panel, "2026-06-08"), rule);

  const fresh = panelFromRule(null, "2026-06-08");
  assert.deepEqual(ruleFromPanel(fresh, "2026-06-08"), { freq: "weekly", interval: 1, start: "2026-06-08", byDay: [1] });
  assert.equal(ruleFromPanel({ ...fresh, days: [] }, "2026-06-08"), null, "no day picked");
  assert.equal(ruleFromPanel({ ...fresh, interval: "0" }, "2026-06-08"), null);
  assert.equal(ruleFromPanel({ ...fresh, endMode: "until", until: "" }, "2026-06-08"), null);
  assert.equal(ruleFromPanel({ ...fresh, endMode: "until", until: "2026-06-01" }, "2026-06-08"), null);
  assert.equal(ruleFromPanel({ ...fresh, endMode: "count", count: "1000" }, "2026-06-08"), null);
  assert.deepEqual(ruleFromPanel({ ...fresh, endMode: "count", count: "3", unit: "daily" }, "2026-06-08"), { freq: "daily", interval: 1, start: "2026-06-08", count: 3 });
  const monthly = { ...fresh, unit: "monthly", monthMode: "nth", nth: "-1", weekday: "5" };
  assert.deepEqual(ruleFromPanel(monthly, "2026-06-08"), { freq: "monthly", interval: 1, start: "2026-06-08", nth: -1, weekday: 5 });
  assert.deepEqual(ruleFromPanel({ ...monthly, monthMode: "day" }, "2026-06-08"), { freq: "monthly", interval: 1, start: "2026-06-08", monthDay: 8 });
});
