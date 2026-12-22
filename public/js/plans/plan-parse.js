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
const CONNECTOR_RE = /(?<![\p{L}\p{N}])(?:at|@|im|in der|bei|in(?!\s+\d))\s+(?=\S)/giu;
const QUOTE_RE = /"([^"\n]+)"|„([^“”"\n]+)[“”"]|“([^”\n]+)”|(?<![\p{L}\p{N}])'([^'\n]+)'(?![\p{L}\p{N}])/u;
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

const LINK_RE = /(?:https?:\/\/|www\.)[^\s<>"]+/giu;
const LINK_TAIL_RE = /[.,;:!?)\]'"]+$/u;
const REPEAT_WEEKDAY_RE = new RegExp(`${WORD}(?:every|each|jeden|jede|jeder)\\s+(${DAY_NAMES})${END}`, "giu");
const REPEAT_DAILY_RE = new RegExp(`${WORD}(?:every\\s*day|each\\s+day|daily|jeden\\s+tag|t[aä]glich|taeglich)${END}`, "giu");
const REPEAT_WEEKLY_RE = new RegExp(`${WORD}(?:every\\s+week|each\\s+week|weekly|jede\\s+woche|w[oö]chentlich|woechentlich)${END}`, "giu");
const WITH_RE = new RegExp(`${WORD}(?:with|mit)\\s+`, "giu");
const NAME_GAP_RE = /^\s*(?:,|&|\+|\band\b|\bund\b)\s*/iu;
const SEPARATOR_RE = /(?:(?<=\p{L}{3}|\p{L}{2}['’]s|\d(?:am|pm))\.(?=\s+\S)|[!?](?=\s+\S)|[;|])/gu;
const EVERYONE_RE = new RegExp(`${WORD}invite\\s+everyone${END}`, "giu");
const ABBREV_RE = /(?:\p{L}str|^(?:st|rd|ave|ln|blvd|dr|nr|mr|mrs|ms|ca|bzw|ggf|inkl))$/iu;
const STREET_DE_RE = /^\p{L}[\p{L}'-]{2,}(?:str\.?|stra(?:ß|ss)e|weg|platz|allee|gasse|ring|damm|ufer)(?:\s+\d{1,4}[a-z]?)?\.?$/iu;
const STREET_EN_RE = /^(?:\d{1,4}\s+)?(?:\p{L}[\p{L}'-]*\s+){1,3}(?:street|st\.?|road|rd\.?|avenue|ave\.?|lane|ln\.?|boulevard|blvd\.?)(?:\s+\d{1,4})?\.?$/iu;
const inside = (index, spans) => spans.some((s) => index >= s.start && index < s.end);

/** True when `match` of SEPARATOR_RE ends a sentence: a full stop after an abbreviation ("str.", "St.") does not. */
const endsSentence = (text, match) => match[0] !== "." || !ABBREV_RE.test(/\p{L}*$/u.exec(text.slice(0, match.index))[0]);

/** True when a standalone segment reads as a street or place ("Augustenstr. 12", "Main Street"). */
const looksLikePlace = (text) => text.length <= 40 && (STREET_DE_RE.test(text) || STREET_EN_RE.test(text));

/** The links in the text as spans. The first one is the plan's link (a "www." one gets https://). */
function findLinks(text) {
  const out = [];
  for (const match of text.matchAll(LINK_RE)) {
    const url = match[0].replace(LINK_TAIL_RE, "");
    if (url.length > 8 || /^www\./i.test(url)) out.push({ start: match.index, end: match.index + url.length, kind: "link", url });
  }
  return out;
}

const linkValue = (spans) => {
  const first = spans.find((s) => s.kind === "link");
  if (!first) return "";
  return /^www\./i.test(first.url) ? `https://${first.url}` : first.url;
};

/** The circle friend whose full name, or unique first name, starts at `at`: { person, end } or null. Longest name wins. */
function personAt(text, at, people, used) {
  let best = null;
  for (const person of people) {
    if (used.includes(person)) continue;
    const first = person.name.trim().split(/\s+/)[0];
    const unique = people.filter((p) => p.name.trim().split(/\s+/)[0].toLowerCase() === first.toLowerCase()).length === 1;
    for (const label of unique ? [person.name.trim(), first] : [person.name.trim()]) {
      const end = at + label.length;
      const fits = label && text.slice(at, end).toLowerCase() === label.toLowerCase() && !/^[\p{L}\p{N}]/u.test(text.slice(end, end + 1));
      if (fits && (!best || end > best.end)) best = { person, end };
    }
  }
  return best;
}

/** The name at `at` that is no friend: one word (letters, digits, ' and -), as { name, end } or null. */
const NOT_NAMES = /^(everyone|everybody|anyone|all|alle|jeder|jede|the|a|an|my|our|friends|family|us|me|you|him|her|them|mich|uns|dir|euch|der|die|das|meinen|meiner)$/i;
function strangerAt(text, at, taken) {
  const word = /^[\p{L}\p{N}][\p{L}\p{N}'’-]*/u.exec(text.slice(at));
  if (!word || NOT_NAMES.test(word[0]) || taken.some((s) => at >= s.start && at < s.end)) return null;
  return { name: word[0], end: at + word[0].length };
}

/** "with max, tim" / "mit Max und Tim": the names after with/mit, friends of `people` or not. Returns { people, unmatched, span } or null. */
function findWho(text, people, taken) {
  for (const hit of hits(WITH_RE, text, taken)) {
    const found = [];
    const unmatched = [];
    let end = hit.end;
    for (let at = hit.end; at < text.length;) {
      const friend = personAt(text, at, people, found);
      const next = friend || strangerAt(text, at, taken);
      if (!next) break;
      if (friend) found.push(friend.person);
      else unmatched.push(next.name);
      end = next.end;
      const gap = text.slice(end).match(NAME_GAP_RE);
      if (!gap) break;
      at = end + gap[0].length;
    }
    // One lowercase stranger ("with drinks") is part of the title, not a person; a list or a capitalised name is people.
    const lone = !found.length && unmatched.length === 1 && !/^\p{Lu}/u.test(unmatched[0]);
    if (found.length || (unmatched.length && !lone)) return { people: found, unmatched, span: { start: hit.start, end, kind: "who" } };
  }
  return null;
}

/** Where the main sentence ends: a sentence end (not after a short word or a number), ";" or "|", outside the spans. */
function findSeparator(raw, spans) {
  for (const match of raw.matchAll(SEPARATOR_RE)) {
    if (match.index === 0 || inside(match.index, spans) || !endsSentence(raw, match)) continue;
    const end = match.index + match[0].length;
    return { start: match.index, end: end + (raw.slice(end).match(/^\s*/)?.[0].length ?? 0) };
  }
  return null;
}

/** "every tuesday", "every day", "weekly", "jeden dienstag", "täglich": { repeat, date, weekday, span } or null. `date` is the next such weekday. */
function findRepeat(text, now, tz, taken) {
  const here = today(now, tz);
  for (const hit of hits(REPEAT_WEEKDAY_RE, text, taken)) {
    const entry = WEEKDAYS.find(([names]) => names.split("|").includes(hit.match[1].toLowerCase()));
    if (!entry) continue;
    const date = plusDays(here.day, (entry[1] - here.weekday + 7) % 7);
    return { repeat: "weekly", date, weekday: entry[1], span: { start: hit.start, end: hit.end, kind: "repeat" } };
  }
  for (const [re, repeat] of [[REPEAT_DAILY_RE, "daily"], [REPEAT_WEEKLY_RE, "weekly"]]) {
    for (const hit of hits(re, text, taken)) return { repeat, date: "", weekday: -1, span: { start: hit.start, end: hit.end, kind: "repeat" } };
  }
  return null;
}

/** The pieces of text[from, to) that no span covers, trimmed, as spans of `kind`. Pieces with no letter or digit are dropped. */
function gaps(text, from, to, spans, kind) {
  const out = [];
  let at = from;
  const push = (end) => {
    const piece = text.slice(at, end);
    const lead = piece.length - piece.trimStart().length;
    const body = piece.trim();
    if (/[\p{L}\p{N}]/u.test(body)) out.push({ start: at + lead, end: at + lead + body.length, kind });
  };
  for (const span of spans.filter((s) => s.end > from && s.start < to).sort((a, b) => a.start - b.start)) {
    if (span.start > at) push(Math.min(span.start, to));
    at = Math.max(at, span.end);
  }
  if (at < to) push(to);
  return out;
}

/** One gap cut into its sentences, as spans of `kind`. The full stop or other separator is dropped. */
function sentences(raw, piece) {
  const text = raw.slice(piece.start, piece.end);
  const cuts = [...text.matchAll(SEPARATOR_RE)].filter((m) => endsSentence(text, m)).map((m) => [m.index, m.index + 1]);
  const out = [];
  let at = 0;
  for (const [from, to] of [...cuts, [text.length, text.length]]) {
    out.push(...gaps(text, at, from, [], piece.kind).map((s) => ({ ...s, start: s.start + piece.start, end: s.end + piece.start })));
    at = to;
  }
  return out;
}

/** The text after the first sentence as spans: one sentence that looks like a street is the place (when `wantPlace`), the rest is description. */
function tailSpans(raw, from, spans, wantPlace) {
  const out = [];
  let found = !wantPlace;
  for (const piece of gaps(raw, from, raw.length, spans, "description")) {
    for (const part of sentences(raw, piece)) {
      const isPlace = !found && looksLikePlace(raw.slice(part.start, part.end));
      if (isPlace) found = true;
      out.push(isPlace ? { ...part, kind: "place" } : part);
    }
  }
  return out;
}

const EMPTY = { title: "", date: "", time: "", place: "", repeat: "", link: "", description: "", who: [], unmatched: [], spans: [] };

/** The date a repeat means: the day found in the text when it is a day of the repeat, else the repeat's own next day. Drops a repeat the day contradicts. */
function repeatDay(repeat, day) {
  if (!repeat) return { repeat: "", date: day?.date || "" };
  if (!day) return { repeat: repeat.repeat, date: repeat.date };
  const clash = repeat.weekday >= 0 && new Date(dayMs(day.date)).getUTCDay() !== repeat.weekday;
  return { repeat: clash ? "" : repeat.repeat, date: day.date };
}

/** The first quoted text of `text` as { title, span } (the span holds the quote marks), or null when it overlaps `spans`. */
function findQuote(text, spans) {
  const match = QUOTE_RE.exec(text);
  const title = match?.slice(1).find((part) => part !== undefined)?.trim();
  if (!title) return null;
  const span = { start: match.index, end: match.index + match[0].length, kind: "title" };
  return spans.some((s) => span.start < s.end && span.end > s.start) ? null : { title, span };
}

/** Everything after the first line break as a description span, or null. */
function findBody(text, from) {
  const body = text.slice(from);
  const lead = body.length - body.trimStart().length;
  const trimmed = body.trim();
  return trimmed ? { start: from + lead, end: from + lead + trimmed.length, kind: "description" } : null;
}

/** Reads a plan from the text. The first line is the plan, everything after the first line break the description. `now` is a ms timestamp, `tz` an IANA zone, `people` the circle friends ({ id, name }) a "with a, b" can name. */
export function parsePlanText(text, now = Date.now(), tz = "UTC", people = []) {
  try {
    const whole = String(text ?? "");
    const lineEnd = whole.search(/\r?\n/);
    const raw = lineEnd < 0 ? whole : whole.slice(0, lineEnd);
    const body = lineEnd < 0 ? null : findBody(whole, lineEnd);
    const spans = findLinks(raw);
    const quote = findQuote(raw, spans);
    if (quote) spans.push(quote.span);
    const everyone = hits(EVERYONE_RE, raw, spans).find((hit) => {
      const before = raw.slice(0, hit.start).trimEnd();
      return !before || /[.!?;|]$/.test(before) || spans.some((span) => span.kind === "link" && span.end === before.length);
    });
    const who = everyone
      ? { people: [], unmatched: [], span: { start: everyone.start, end: everyone.end, kind: "who", everyone: true } }
      : findWho(raw, people, spans);
    if (who) spans.push(who.span);
    const sep = findSeparator(raw, spans);
    const head = sep ? raw.slice(0, sep.start) : raw;
    const repeat = findRepeat(head, now, tz, spans);
    if (repeat) spans.push(repeat.span);
    const day = findDay(head, now, tz, spans);
    if (day) spans.push(day.span);
    const time = findTime(head, day || repeat, spans);
    if (time) spans.push(time.span);
    const connector = findConnector(head, spans);
    const split = connector ? connector.end : head.length;
    const headEnd = connector ? connector.start : head.length;
    const place = connector ? tidy(head.slice(split), spans, split) : "";
    const placeSpan = place ? placeSpanOf(head, connector, spans) : null;
    if (placeSpan) spans.push(placeSpan);
    const title = quote ? quote.title : tidy(head.slice(0, headEnd), spans);
    const lead = quote ? gaps(head, 0, headEnd, spans, "description").filter((s) => tidy(head.slice(s.start, s.end), [])) : [];
    const tail = sep ? tailSpans(raw, sep.end, spans, !place) : [];
    const street = tail.find((s) => s.kind === "place");
    const notes = [...lead, ...tail.filter((s) => s !== street), ...(body ? [body] : [])];
    const when = repeatDay(repeat, day);
    return {
      title,
      date: when.date,
      time: time?.time || "",
      place: street ? raw.slice(street.start, street.end).replace(/(?<=\d)\.$/, "") : place,
      repeat: when.repeat,
      link: linkValue(spans),
      description: notes.map((s) => whole.slice(s.start, s.end)).join(" ").slice(0, 280),
      who: who?.people || [],
      unmatched: who?.unmatched || [],
      spans: [...spans, ...(title && !quote ? gaps(head, 0, headEnd, spans, "title") : []), ...lead, ...tail, ...(body ? [body] : [])].sort((a, b) => a.start - b.start),
    };
  } catch {
    return { ...EMPTY, who: [], unmatched: [], spans: [] };
  }
}
