import { el } from "../lib.js";
import { CIRCLE_COUNTS_COPY } from "./circle-counts-copy.js";

/** "3 Wine lovers · 5 Friends joining", or "" when the server sent no groups. */
export function circleCountsText(groups) {
  if (!groups?.length) return "";
  return groups.map((group) => `${group.count} ${group.name}`).join(CIRCLE_COUNTS_COPY.separator) + CIRCLE_COUNTS_COPY.suffix;
}

/** The counts line for a plan card or the details sheet, or null for one-circle plans. */
export function circleCountsLine(plan) {
  const text = circleCountsText(plan?.joinedByCircle);
  if (!text) return null;
  return el("p", { class: "circle-counts", role: "group", "aria-label": `${CIRCLE_COUNTS_COPY.label}: ${text}`, text });
}
