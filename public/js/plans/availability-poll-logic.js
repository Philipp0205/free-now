import { AP_COPY } from "./availability-poll-copy.js";

export const AP_MIN_OPTIONS = 2;
export const AP_MAX_OPTIONS = 6;
export const AP_TITLE_MAX = 60;

/** A fresh ask sheet draft: no title and two empty option rows. */
export function emptyPollDraft() {
  return { title: "", options: [{ date: "", time: "" }, { date: "", time: "" }] };
}

/** True while another option row may be added. */
export function canAddOption(draft) {
  return draft.options.length < AP_MAX_OPTIONS;
}

/** The first thing wrong with the draft as a message, or "" when it can be sent. `today` is YYYY-MM-DD in the app zone. */
export function pollDraftError(draft, today) {
  if (draft.title.trim().length > AP_TITLE_MAX) return AP_COPY.errTitle;
  const rows = draft.options;
  if (rows.length < AP_MIN_OPTIONS || rows.length > AP_MAX_OPTIONS) return AP_COPY.errCount;
  if (rows.some((row) => !/^\d{4}-\d{2}-\d{2}$/.test(row.date))) return AP_COPY.errDate;
  if (rows.some((row) => row.date < today)) return AP_COPY.errPast;
  const keys = rows.map((row) => `${row.date}|${row.time || ""}`);
  return new Set(keys).size === keys.length ? "" : AP_COPY.errDuplicate;
}

/** The POST body: the title and every option as { date, time } with the time left out when empty. */
export function pollBody(draft) {
  return {
    title: draft.title.trim(),
    options: draft.options.map((row) => (row.time ? { date: row.date, time: row.time } : { date: row.date })),
  };
}

/** The option ids to send after tapping one: the ones already picked, with this one switched. */
export function toggledVotes(poll, optionId) {
  const picked = poll.options.filter((option) => option.mine).map((option) => option.id);
  return picked.includes(optionId) ? picked.filter((id) => id !== optionId) : [...picked, optionId];
}
