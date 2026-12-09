// Pure logic for the repeat picker: no DOM. A draft is { kind, rule, open, panel }.
// kind is "never", "daily", "weekly", "monthly" (the presets for the chosen date) or "custom" (rule holds it).

/** A day's weekday (0 is Sunday) and which one of the month it is: 1..4, or -1 for the 5th (shown as last). */
export function dayFacts(date) {
  const [year, month, day] = date.split("-").map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  const nth = Math.ceil(day / 7);
  return { weekday, day, nth: nth === 5 ? -1 : nth };
}

/** A fresh draft for a plan that does not repeat. */
export function emptyRepeat() {
  return { kind: "never", rule: null, open: false, panel: null };
}

/** The rule a preset means on `date`. */
export function presetRule(kind, date) {
  const { weekday, nth } = dayFacts(date);
  if (kind === "daily") return { freq: "daily", interval: 1, start: date };
  if (kind === "weekly") return { freq: "weekly", interval: 1, start: date, byDay: [weekday] };
  return { freq: "monthly", interval: 1, start: date, nth, weekday };
}

/** The rule to send for a draft on `date`, or null when it does not repeat. */
export function repeatRule(draft, date) {
  if (draft.kind === "never") return null;
  if (draft.kind === "custom") return { ...draft.rule, start: date };
  return presetRule(draft.kind, date);
}

const bare = (rule) => JSON.stringify({ ...rule, start: undefined });

/** True when two rules repeat the same way, whatever their start. */
export function sameRule(a, b) {
  return (a ? bare(a) : "") === (b ? bare(b) : "");
}

/** The draft for an existing rule: a preset when it is one on `date`, else custom. */
export function repeatFromRule(rule, date) {
  if (!rule) return emptyRepeat();
  const preset = ["daily", "weekly", "monthly"].find((kind) => sameRule(rule, presetRule(kind, date)));
  return { kind: preset ?? "custom", rule: preset ? null : rule, open: false, panel: null };
}

/** The editor fields for a rule (or a fresh one) on `date`. */
export function panelFromRule(rule, date) {
  const facts = dayFacts(date);
  const base = {
    interval: "1", unit: "weekly", days: [facts.weekday], monthMode: "day", monthDay: facts.day,
    nth: facts.nth, weekday: facts.weekday, endMode: "never", until: "", count: "5", error: "",
  };
  if (!rule) return base;
  return {
    ...base,
    interval: String(rule.interval),
    unit: rule.freq,
    days: rule.byDay ?? base.days,
    monthMode: rule.nth !== undefined ? "nth" : "day",
    monthDay: rule.monthDay ?? base.monthDay,
    nth: rule.nth ?? base.nth,
    weekday: rule.weekday ?? base.weekday,
    endMode: rule.until ? "until" : rule.count ? "count" : "never",
    until: rule.until ?? "",
    count: rule.count ? String(rule.count) : base.count,
  };
}

const whole = (text, min, max) => {
  const value = Number(text);
  return Number.isInteger(value) && value >= min && value <= max ? value : null;
};

/** The rule an editor describes on `date`, or null while a field is not valid. */
export function ruleFromPanel(panel, date) {
  const interval = whole(panel.interval, 1, 99);
  if (interval === null) return null;
  const rule = { freq: panel.unit, interval, start: date };
  if (panel.unit === "weekly") {
    if (panel.days.length === 0) return null;
    rule.byDay = [...panel.days].sort((a, b) => a - b);
  }
  if (panel.unit === "monthly") {
    if (panel.monthMode === "day") rule.monthDay = panel.monthDay;
    else Object.assign(rule, { nth: Number(panel.nth), weekday: Number(panel.weekday) });
  }
  if (panel.endMode === "until") {
    if (!panel.until || panel.until < date) return null;
    rule.until = panel.until;
  }
  if (panel.endMode === "count") {
    const count = whole(panel.count, 1, 999);
    if (count === null) return null;
    rule.count = count;
  }
  return rule;
}
