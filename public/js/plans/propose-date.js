import { state } from "../state.js";
import { planDayChoice, planDayDate } from "../when.js";
import { appTz } from "../lib.js";
import { planOpen } from "../plan-share.js";

/** Guests of an open plan can suggest another day. The host just edits the plan. */
export function canProposeDate(plan) {
  return Boolean(plan?.creator) && plan.creator.id !== state.me.user.id && !plan.removedBy && planOpen(plan);
}

/** The draft the sheet edits: the plan's current day and time to start from. */
export function proposeDraft(plan) {
  return {
    id: plan.id,
    day: planDayChoice(plan.forDate, Date.now(), appTz()),
    date: plan.forDate || "",
    time: plan.time || "",
    note: "",
    busy: false,
  };
}

/** The POST body for a draft, or null when no day is chosen. */
export function proposeBody(draft) {
  const date = planDayDate(draft.day, draft.date, Date.now(), appTz());
  if (!date) return null;
  const body = { date, note: draft.note };
  if (draft.time) body.time = draft.time;
  return body;
}
