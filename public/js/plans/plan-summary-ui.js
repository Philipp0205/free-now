import { el, appTz } from "../lib.js";
import { render } from "../render.js";
import { state } from "../state.js";
import { planDayRange } from "../when.js";
import { PLAN_SUMMARY_COPY } from "./plan-summary-copy.js";
import { planSummary } from "./plan-summary.js";

/** The summary row's name, date and time from the sheet's drafts. */
function currentSummary() {
  return planSummary({
    note: state.noteDraft,
    date: state.planDate,
    today: planDayRange(Date.now(), appTz()).today,
    time: state.planTime,
    endTime: state.endDraft.until,
    endDay: state.endDraft.day,
  });
}

/** The one row: "Tacos · Fri 12 Dec · 19:00–21:00". Tapping it opens or closes the editors. */
function summaryRow() {
  const { name, rest } = currentSummary();
  const open = Boolean(state.planSummaryOpen);
  return el("button", {
    class: open ? "plan-summary-row open" : "plan-summary-row",
    type: "button",
    id: "plan-summary-toggle",
    "aria-label": `${PLAN_SUMMARY_COPY.label}: ${name || PLAN_SUMMARY_COPY.name}${PLAN_SUMMARY_COPY.joiner}${rest}`,
    "aria-expanded": open ? "true" : "false",
    "aria-controls": open ? "plan-summary-body" : null,
    onclick: () => { state.planSummaryOpen = !open; render(); },
  }, [
    el("span", { class: "plan-summary-text" }, [
      el("span", { class: name ? "plan-summary-name" : "plan-summary-name blank", text: name || PLAN_SUMMARY_COPY.name }),
      el("span", { class: "plan-summary-rest", text: `${PLAN_SUMMARY_COPY.joiner}${rest}` }),
    ]),
    el("span", { class: "more-options-chevron", "aria-hidden": "true" }),
  ]);
}

/** Redraws the row text while a field inside it changes. */
export function paintPlanSummary() {
  document.querySelector(".plan-summary-row")?.replaceWith(summaryRow());
}

/** The summary row, and the given editors right under it while it is open. */
export function planSummaryGroup(editors) {
  const open = Boolean(state.planSummaryOpen);
  return el("div", { class: open ? "plan-summary open" : "plan-summary" }, [
    summaryRow(),
    open ? el("div", { class: "plan-summary-body", id: "plan-summary-body", oninput: paintPlanSummary }, editors) : null,
  ]);
}
