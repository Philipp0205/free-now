import { el } from "../lib.js";
import { CATEGORY_COPY } from "./category-copy.js";

/** The small emoji chip with the category name on a plan card or sheet. "other" or none gives null. */
export function categoryChip(plan, className = "category-chip") {
  const entry = CATEGORY_COPY.names[plan?.category];
  if (!entry) return null;
  return el("span", {
    class: className,
    role: "img",
    "data-category": plan.category,
    "aria-label": CATEGORY_COPY.chipLabel(entry.name),
    text: `${entry.emoji} ${entry.name}`,
  });
}

/** The "Category" select for the plan form. draft.category is "auto" (or unset) or a category. */
export function categoryField(draft, id) {
  const select = el("select", {
    id,
    class: "sheet-control",
    onchange: (event) => { draft.category = event.target.value; },
  }, [
    el("option", { value: "auto", text: CATEGORY_COPY.auto }),
    ...Object.entries(CATEGORY_COPY.names).map(([value, entry]) => el("option", { value, text: `${entry.emoji} ${entry.name}` })),
    el("option", { value: "other", text: CATEGORY_COPY.other }),
  ]);
  select.value = draft.category || "auto";
  return el("label", { class: "sheet-group" }, [
    el("span", { class: "sheet-label", text: CATEGORY_COPY.label }),
    select,
  ]);
}

/** The category to send: null for Auto, so the server classifies from the text. */
export function categoryBody(draft) {
  return !draft.category || draft.category === "auto" ? null : draft.category;
}
