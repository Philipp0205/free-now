/** User-facing copy for repeating plans, and the pure functions that turn a rule into words. */
export const REPEAT_COPY = {
  label: "Repeats",
  stop: "Stop repeating",
  stopped: "Not repeating anymore.",
  never: "Doesn't repeat",
  daily: "Daily",
  custom: "Custom\u2026",
  every: "Every",
  unit: "Unit",
  ends: "Ends",
  endNever: "Never",
  endOn: "On",
  endAfter: "After",
  times: "times",
  done: "Done",
  cancel: "Cancel",
  monthDayMode: "Month repeat",
  onThe: "On the",
  nthLabel: "Which one",
  weekdayLabel: "Weekday",
  endsOnLabel: "End date",
  endsAfterLabel: "Number of times",
  daysLabel: "Days of the week",
  problem: "Check the days and the end of the repeat.",
};

export const UNIT_OPTIONS = [
  { value: "daily", label: "day(s)" },
  { value: "weekly", label: "week(s)" },
  { value: "monthly", label: "month(s)" },
];

export const NTH_OPTIONS = [
  { value: "1", label: "1st" },
  { value: "2", label: "2nd" },
  { value: "3", label: "3rd" },
  { value: "4", label: "4th" },
  { value: "-1", label: "last" },
];

const LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const SHORT = LONG.map((name) => name.slice(0, 3));
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const NTH_NAMES = { 1: "1st", 2: "2nd", 3: "3rd", 4: "4th", "-1": "last" };

/** Weekdays Monday first, as { value: 0..6 (0 is Sunday), short, long }. Used for the chips and the weekday select. */
export const WEEK = [1, 2, 3, 4, 5, 6, 0].map((value) => ({ value, short: SHORT[value], long: LONG[value] }));

/** "1st", "2nd", "3rd", "4th" or "last". */
export function nthName(nth) {
  return NTH_NAMES[nth] ?? "";
}

/** The label of a preset option for a date: its weekday (0..6) and which one of the month it is (1..4 or -1). */
export function presetLabel(kind, weekday, nth) {
  if (kind === "daily") return REPEAT_COPY.daily;
  if (kind === "weekly") return `Weekly on ${LONG[weekday]}`;
  if (kind === "monthly") return `Monthly on the ${nthName(nth)} ${LONG[weekday]}`;
  return REPEAT_COPY.never;
}

/** "31 Mar", with the year when it is not the year of `today`. */
function shortDay(iso, today) {
  const [year, month, day] = iso.split("-").map(Number);
  const base = `${day} ${MONTHS[month - 1]}`;
  return today && String(year) === today.slice(0, 4) ? base : `${base} ${year}`;
}

function every(rule, unit, plural) {
  return rule.interval === 1 ? `Every ${unit}` : `Every ${rule.interval} ${plural}`;
}

function pattern(rule) {
  if (rule.freq === "daily") return every(rule, "day", "days");
  if (rule.freq === "weekly") {
    const days = WEEK.filter((day) => rule.byDay.includes(day.value)).map((day) => day.short).join(", ");
    return `${every(rule, "week", "weeks")} on ${days}`;
  }
  const where = rule.monthDay !== undefined ? `day ${rule.monthDay}` : `the ${nthName(rule.nth)} ${SHORT[rule.weekday]}`;
  if (rule.interval === 1) return rule.monthDay !== undefined ? `Monthly on ${where}` : `Every month on ${where}`;
  return `Every ${rule.interval} months on ${where}`;
}

/**
 * One line for a rule: "Every 2 weeks on Mon, Thu · until 31 Mar". Empty for no rule.
 * The year shows when the end is not in the year of `today` (the rule's start when omitted), so the
 * picker and the saved card agree even though saving moves the start to the first occurrence.
 */
export function ruleSummary(rule, today = rule?.start) {
  if (!rule) return "";
  let end = "";
  if (rule.until) end = ` \u00b7 until ${shortDay(rule.until, today)}`;
  if (rule.count) end = ` \u00b7 ${rule.count} ${rule.count === 1 ? "time" : "times"}`;
  return `${pattern(rule)}${end}`;
}

/** The quiet line on a card or in the detail sheet, or an empty string when the plan does not repeat. */
export function repeatsLine(rule, today) {
  return ruleSummary(rule, today);
}

/** The label of the selected custom option. */
export function customLabel(rule, today) {
  return `Custom: ${ruleSummary(rule, today)}`;
}
