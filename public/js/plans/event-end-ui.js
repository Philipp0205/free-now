import { el, markEmpty } from "../lib.js";
import { render } from "../render.js";
import { END_COPY } from "./event-end-copy.js";
import { endMaxDay, fitEndDay } from "./event-end.js";

/** The end date input: same look as the plan date, min is the start day, max is 30 days after it. */
function endDateInput(draft, idBase, startDay) {
  const input = el("input", {
    id: `${idBase}-date`,
    class: "sheet-control",
    type: "date",
    "aria-label": END_COPY.dateLabel,
    min: startDay,
    max: endMaxDay(startDay),
    onchange: (event) => {
      const value = event.target.value;
      Object.assign(draft, { day: value > startDay ? value : "", dayTouched: true, error: "" });
      render();
    },
  });
  input.value = draft.day || startDay;
  return el("label", { class: "sheet-group" }, [el("span", { class: "sheet-label", text: END_COPY.dateLabel }), input]);
}

/**
 * The optional end: a native time input (empty means no end) and an end date that starts on the start day.
 * Writes to `draft` on input. `idBase` keeps ids apart between the sheets; `startDay` is the event's start date.
 */
export function endField(draft, idBase = "free-end", startDay = "") {
  if (startDay) fitEndDay(draft, startDay);
  const input = el("input", {
    id: `${idBase}-time`,
    class: "sheet-control",
    type: "time",
    "aria-label": END_COPY.endLabel,
    oninput: (event) => {
      Object.assign(draft, { until: markEmpty(event.target).value, touched: true, error: "" });
    },
  });
  input.value = draft.until || "";
  markEmpty(input);
  return el("div", { class: "sheet-form" }, [
    el("label", { class: "sheet-group" }, [
      el("span", { class: "sheet-label", text: END_COPY.label }),
      input,
      draft.error ? el("p", { class: "time-error", role: "alert", text: draft.error }) : null,
    ]),
    startDay ? endDateInput(draft, idBase, startDay) : null,
  ]);
}
