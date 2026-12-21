/** Every word Wrapped shows. Short, playful, lowercase friendly, with a little taco. */

import { CATEGORY_COPY } from "../plans/category-copy.js";

export const WRAPPED_COPY = {
  taco: "🌮",
  entryTitle: (year) => `Your ${year} Wrapped`,
  entryLine: "Your year with your friends, in a few taps.",
  open: "Open",
  openLabel: "Open Wrapped",
  dismiss: "×",
  dismissLabel: "Dismiss Wrapped",
  accountSummary: "Your year in a few cards",
  dialogLabel: (year) => `Your ${year} Wrapped story`,
  close: "×",
  closeLabel: "Close Wrapped",
  next: "Next card",
  back: "Previous card",
  progress: (at, total) => `Card ${at} of ${total}`,
  error: "Could not load your Wrapped.",
  retry: "Retry",
  introLine: "Ready for a look back? Tap to go through it.",
  introTitle: (year) => `Your ${year} Wrapped`,
  summaryTitle: "All in one place",
  quiet: "A quiet year. Plenty of room for tacos next year.",
};

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** "2026-09-09" as "9 September 2026". */
function sinceLabel(iso) {
  const [year, month, day] = iso.split("-").map(Number);
  return `${day} ${MONTHS[month - 1]} ${year}`;
}

/** The footnote that says why event numbers cover less than the year. */
export function sinceNote(iso, year) {
  if (year && iso > `${year}-12-31`) return `Plans are only kept for 90 days, so no event history remains for ${year}.`;
  return `Plans are only kept for 90 days, so plans and free now numbers count since ${sinceLabel(iso)}.`;
}

function plansText(card) {
  const hosted = card.hosted ? `And you hosted ${card.hosted}.` : "";
  return { kicker: "You showed up", big: String(card.joined), line: `${card.joined === 1 ? "plan" : "plans"} joined. ${hosted}`.trim() };
}

function buddiesText() {
  return { kicker: "Your taco crew", big: "", line: "The people you said yes with the most." };
}

function busiestText(card) {
  const parts = [];
  if (card.month) parts.push(`${MONTHS[card.month.month - 1]} was your busiest month`);
  if (card.weekday) parts.push(`${WEEKDAYS[card.weekday.weekday]} is your day`);
  return {
    kicker: "Your rhythm",
    big: card.month ? MONTHS[card.month.month - 1] : WEEKDAYS[card.weekday.weekday],
    line: `${parts.join(". ")}.`,
  };
}

function circlesText(card) {
  const joined = card.joined ? ` ${card.joined} new this year.` : "";
  return {
    kicker: "Your people",
    big: String(card.count),
    line: `${card.count === 1 ? "circle" : "circles"} to hang out in.${joined}`,
  };
}

const CARD_TEXT = {
  intro: (card, year) => ({ kicker: WRAPPED_COPY.taco, big: WRAPPED_COPY.introTitle(year), line: WRAPPED_COPY.introLine }),
  plans: plansText,
  presses: (card) => ({ kicker: "Free now", big: String(card.count), line: `${card.count === 1 ? "time" : "times"} you told friends you were free.` }),
  messages: (card) => ({ kicker: "You had things to say", big: String(card.count), line: `${card.count === 1 ? "message" : "messages"} sent in your circles.` }),
  buddies: buddiesText,
  awards: () => ({ kicker: "Circle awards", big: "", line: "Who hosted and who joined the most." }),
  busiest: busiestText,
  circles: circlesText,
  category: (card) => ({ kicker: "Your favourite category", big: CATEGORY_COPY.names[card.category]?.name || CATEGORY_COPY.other, line: "The kind of plan you joined or hosted most." }),
};

/** The kicker, big text and line for one card. The buddy list and the summary rows come from their own helpers. */
export function cardText(card, year) {
  return CARD_TEXT[card.id](card, year);
}

/** One buddy line: "Sam, 4 together". */
export function buddyLine(buddy) {
  return `${buddy.name}, ${buddy.shared} together`;
}

/** One award line: "🏆 Top host: Bea, 5 plans". The viewer shows as "You". */
export function awardLine(label, winner) {
  const who = winner.isMe ? "You" : winner.name;
  return `🏆 ${label}: ${who}, ${winner.count} ${winner.count === 1 ? "plan" : "plans"}`;
}

export const AWARD_LABELS = { host: "Top host", joiner: "Top joiner" };

/** The label and value rows of the summary card. Rows with nothing in them are left out. */
export function summaryRows(data) {
  const rows = [
    ["Plans joined", data.plansJoined],
    ["Plans hosted", data.plansHosted],
    ["Free now presses", data.freeNowPresses],
    ["Messages sent", data.messagesSent],
    ["Circles", data.circles],
    ["Circles joined", data.circlesJoined],
  ];
  const top = data.topBuddies[0];
  if (top) rows.push(["Top buddy", top.name]);
  if (data.busiestMonth) rows.push(["Busiest month", MONTHS[data.busiestMonth.month - 1]]);
  if (data.busiestWeekday) rows.push(["Busiest day", WEEKDAYS[data.busiestWeekday.weekday]]);
  if (data.favouriteCategory) rows.push(["Favourite category", CATEGORY_COPY.names[data.favouriteCategory.category]?.name || CATEGORY_COPY.other]);
  return rows.filter(([, value]) => value !== 0);
}
