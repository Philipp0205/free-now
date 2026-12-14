/** Pure parser for "tacos tomorrow 7 at luigi's". No DOM, no clock of its own: `now` and `tz` come in. Never throws. */

const WORD = "(?<![\\p{L}\\p{N}])";
const END = "(?![\\p{L}\\p{N}])";
const LEAD = "(?:(?:at|um|@)\\s+)?";

const WEEKDAYS = [
  ["sunday|sun|sonntag|so", 0],
  ["monday|mon|montag|mo", 1],
  ["tuesday|tues|tue|dienstag|di", 2],
  ["wednesday|wed|mittwoch|mi", 3],
  ["thursday|thurs|thur|thu|donnerstag|do", 4],
  ["friday|fri|freitag|fr", 5],
  ["saturday|sat|samstag|sonnabend|sa", 6],
];
const DAY_NAMES = WEEKDAYS.map(([names]) => names).join("|");
const WEEKDAY_RE = new RegExp(`${WORD}(?:(on|am|next|n[aä]chsten?|kommenden)\\s+)?(${DAY_NAMES})${END}`, "giu");
const SOON_RE = new RegExp(`${WORD}(?:day after tomorrow|[uü]bermorgen|uebermorgen|heute abend|tonight|today|heute|tomorrow|morgen)${END}`, "giu");
const DATE_RE = new RegExp(`${WORD}(?:(?:am|on)\\s+)?(\\d{1,2})\\.(\\d{1,2})\\.?(\\d{4})?${END}`, "giu");
const CLOCK_RE = new RegExp(`${WORD}${LEAD}(\\d{1,2})(?::(\\d{2})|\\.(\\d{2})(?=\\s*uhr))\\s*(am|pm|uhr)?${END}`, "giu");
const MERIDIEM_RE = new RegExp(`${WORD}${LEAD}(\\d{1,2})\\s*(am|pm|uhr)${END}`, "giu");
const AT_HOUR_RE = new RegExp(`${WORD}(?:at|um|@)\\s+(\\d{1,2})(?![\\p{L}\\p{N}:.])`, "giu");
const AFTER_DAY_RE = /^\s+(\d{1,2})(?![\p{L}\p{N}:.])/u;
const CONNECTOR_RE = /(?<![\p{L}\p{N}])(?:at|@|im|in der|bei)\s+(?=\S)/giu;
const DANGLING_RE = /(?:^|\s+)(?:at|on|um|am|im|bei|in der|in|for|f[uü]r|@|next|the|a)\s*$/iu;
const LEADING_RE = /^\s*(?:at|on|um|@|for|f[uü]r)\s+/iu;

const pad = (n) => String(n).padStart(2, "0");
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
const dayMs = (day) => Date.parse(`${day}T00:00:00Z`);

/** Today's calendar day and weekday in `tz`, as { day: "YYYY-MM-DD", weekday: 0..6 }. */
function today(now, tz) {
  let day;
  try {
    day = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  } catch {
    day = iso(now);
  }
  return { day, weekday: new Date(dayMs(day)).getUTCDay() };
}

const plusDays = (day, count) => iso(dayMs(day) + count * 86400000);

function realDate(year, month, day) {
  const text = `${year}-${pad(month)}-${pad(day)}`;
  return month >= 1 && month <= 12 && iso(dayMs(text)) === text ? text : "";
}

/** The first non-overlapping hit of `re` in `text`, as { match, start, end }. */
function hits(re, text, taken) {
  const out = [];
  for (const match of text.matchAll(re)) {
    const start = match.index;
    const end = start + match[0].length;
    if (!taken.some((span) => start < span.end && end > span.start)) out.push({ match, start, end });
  }
  return out;
}

function soonOffset(word) {
  const w = word.toLowerCase();
  if (/(day after tomorrow|bermorgen|uebermorgen)/.test(w)) return 2;
  return /^(tomorrow|morgen)$/.test(w) ? 1 : 0;
}

/** Short names (mo, sat) only count with a prefix word ("on", "am") or a time behind them. */
function weekdayIndex(match, text, end) {
  const name = match[2].toLowerCase();
  const short = name.length <= 3 || name === "tues" || name === "thur";
  const entry = WEEKDAYS.find(([names]) => names.split("|").includes(name));
  if (!entry) return -1;
  const hasTime = /^\s+(?:(?:at|um|@)\s+)?\d/i.test(text.slice(end));
  if (short && !match[1] && !hasTime) return -1;
  return entry[1];
}

function dayFor(match, text, end, now, tz) {
  const here = today(now, tz);
  const index = weekdayIndex(match, text, end);
  if (index < 0) return null;
  let ahead = (index - here.weekday + 7) % 7;
  if (/^(next|n[aä]chsten?|kommenden)$/i.test(match[1] || "") && ahead === 0) ahead = 7;
  return plusDays(here.day, ahead);
}

/** Finds the day. Returns { date, span } or null. Order: soon words, dates, weekdays. */
function findDay(text, now, tz, taken) {
  const here = today(now, tz).day;
  for (const hit of hits(SOON_RE, text, taken)) {
    return { date: plusDays(here, soonOffset(hit.match[0])), span: { start: hit.start, end: hit.end, kind: "date" } };
  }
  for (const hit of hits(DATE_RE, text, taken)) {
    const [, d, m, y] = hit.match;
    let date = realDate(y || here.slice(0, 4), Number(m), Number(d));
    if (date && !y && date < here) date = realDate(Number(here.slice(0, 4)) + 1, Number(m), Number(d));
    if (date || y) return { date: date >= here ? date : "", span: { start: hit.start, end: hit.end, kind: "date" } };
  }
  for (const hit of hits(WEEKDAY_RE, text, taken)) {
    const date = dayFor(hit.match, text, hit.end, now, tz);
    if (date) return { date, span: { start: hit.start, end: hit.end, kind: "date" } };
  }
  return null;
}

/** An hour and minutes to "HH:MM", with am/pm; "" when out of range. */
function clock(hour, minute, mer) {
  let h = Number(hour);
  const m = Number(minute || 0);
  const tag = (mer || "").toLowerCase();
  if (tag === "am" || tag === "pm") {
    if (h < 1 || h > 12) return "";
    h = (h % 12) + (tag === "pm" ? 12 : 0);
  }
  return h <= 23 && m <= 59 ? `${pad(h)}:${pad(m)}` : "";
}

/** A bare hour of an evening plan: 1 to 11 means pm. */
const bareHour = (hour) => {
  const h = Number(hour);
  if (h < 1) return "";
  return clock(h <= 11 ? h + 12 : h, 0);
};

function timeSpan(hit, time) {
  return time ? { time, span: { start: hit.start, end: hit.end, kind: "time" } } : null;
}

/** Finds the time. `day` is the day span (a bare hour may follow it). Returns { time, span } or null. */
function findTime(text, day, taken) {
  for (const hit of hits(CLOCK_RE, text, taken)) {
    const found = timeSpan(hit, clock(hit.match[1], hit.match[2] ?? hit.match[3], hit.match[4]));
    if (found) return found;
  }
  for (const hit of hits(MERIDIEM_RE, text, taken)) {
    const mer = hit.match[2].toLowerCase() === "uhr" ? "" : hit.match[2];
    const found = timeSpan(hit, clock(hit.match[1], 0, mer));
    if (found) return found;
  }
  for (const hit of hits(AT_HOUR_RE, text, taken)) {
    const found = timeSpan(hit, bareHour(hit.match[1]));
    if (found) return found;
  }
  return afterDay(text, day, taken);
}

function afterDay(text, day, taken) {
  if (!day) return null;
  const rest = text.slice(day.span.end).match(AFTER_DAY_RE);
  if (!rest) return null;
  const time = bareHour(rest[1]);
  const span = { start: day.span.end, end: day.span.end + rest[0].length, kind: "time" };
  return time && !taken.some((s) => span.start < s.end && span.end > s.start) ? { time, span } : null;
}

/** The place connector ("at", "@", "im", "in der", "bei") that is not inside a day or time span. */
function findConnector(text, spans) {
  for (const hit of hits(CONNECTOR_RE, text, spans)) return hit;
  return null;
}

/** Text with `spans` cut out and dangling connector words trimmed off both ends. */
function tidy(text, spans, offset = 0) {
  let out = "";
  let at = 0;
  const own = spans.map((s) => ({ start: s.start - offset, end: s.end - offset })).filter((s) => s.end > 0 && s.start < text.length).sort((a, b) => a.start - b.start);
  for (const span of own) {
    out += text.slice(at, Math.max(span.start, at)) + " ";
    at = Math.max(at, span.end);
  }
  out = `${out}${text.slice(at)}`.replace(/\s+/g, " ").replace(/^[\s,;:\-–]+|[\s,;:\-–]+$/g, "");
  for (let guard = 0; guard < 4; guard += 1) {
    const next = out.replace(DANGLING_RE, "").replace(LEADING_RE, "").trim();
    if (next === out) break;
    out = next;
  }
  return out;
}

/** The place span: the connector word up to the next day or time span, or the end of the text. */
function placeSpanOf(raw, connector, spans) {
  const next = spans.filter((s) => s.start >= connector.end).map((s) => s.start);
  const end = Math.min(raw.length, ...next);
  const text = raw.slice(connector.start, end).trimEnd();
  return text.length > connector.end - connector.start ? { start: connector.start, end: connector.start + text.length, kind: "place" } : null;
}

const EMPTY = { title: "", date: "", time: "", place: "", spans: [] };

/** Reads a plan from one line of text. `now` is a ms timestamp, `tz` an IANA zone. */
export function parsePlanText(text, now = Date.now(), tz = "UTC") {
  try {
    const raw = String(text ?? "");
    const spans = [];
    const day = findDay(raw, now, tz, spans);
    if (day) spans.push(day.span);
    const time = findTime(raw, day, spans);
    if (time) spans.push(time.span);
    const connector = findConnector(raw, spans);
    const split = connector ? connector.end : raw.length;
    const headEnd = connector ? connector.start : raw.length;
    const place = connector ? tidy(raw.slice(split), spans, split) : "";
    const placeSpan = place ? placeSpanOf(raw, connector, spans) : null;
    if (placeSpan) spans.push(placeSpan);
    return {
      title: tidy(raw.slice(0, headEnd), spans),
      date: day?.date || "",
      time: time?.time || "",
      place,
      spans: spans.sort((a, b) => a.start - b.start),
    };
  } catch {
    return { ...EMPTY, spans: [] };
  }
}
