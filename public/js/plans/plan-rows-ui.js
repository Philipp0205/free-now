import { appTz, el, icon } from "../lib.js";
import { render } from "../render.js";
import { state } from "../state.js";
import { chosenPlanDay } from "../composer.js";
import { planDayRange } from "../when.js";
import { shareToggle } from "../map-card.js";
import { CATEGORY_COPY } from "./category-copy.js";
import { categoryOptions, guessCategory } from "./category-match.js";
import { planKind, whenLine } from "./invite-card-logic.js";
import { invitePeople } from "./private-event.js";
import { repeatRule } from "./repeat-rule.js";
import { ruleSummary } from "./repeat-copy.js";
import { INVITE_CARD_COPY as C } from "./invite-card-copy.js";
import { PLAN_SHEET_COPY as P } from "./plan-sheet-copy.js";
import { photoField } from "./event-photo-ui.js";
import { inlineEditor } from "./plan-inline-ui.js";

/** The one list of plan rows under the text field: title, when, repeat, place, description, link, who. Each has the colour of its highlight in the text. */

export const isOpen = (key) => Boolean(state.planOpen[key]);

/** The title the typed text parsed to. This is what Add plan sends as the plan name. */
export function planTitle() {
  return state.planOpen.title || "";
}

/** Flips one inline part of the sheet and paints it. */
export function flip(key) {
  state.planOpen[key] = !state.planOpen[key];
  render();
}

/** Flips a row's editor and, when it opens, puts focus in the editor's field `id` and keeps the row in view. */
function flipFocus(key, id) {
  flip(key);
  if (isOpen(key)) queueMicrotask(() => focusEditor(id));
}

/** Focuses the field `id` of an open row and scrolls the row into view, so a keyboard does not cover it. */
function focusEditor(id) {
  const field = document.getElementById(id);
  field?.focus();
  if (id === "where-query") field.select?.();
  field?.closest(".prow")?.scrollIntoView({ block: "nearest" });
}

/** True when the day and time make a now plan (a social), false for a scheduled or repeating plan. */
export function isNowPlan() {
  return state.repeatDraft.kind === "never" && planKind(state.planDate, state.planTime, Date.now(), appTz()) === "now";
}

/** The when row text: "Fri 18 Dec · 20:00", or "Now" for a now plan. */
export function whenText() {
  if (isNowPlan()) return C.now;
  return whenLine(chosenPlanDay(), state.planTime) || C.pickDay;
}

/** The host of the link, or the link itself when it does not parse. */
function linkHost(link) {
  try {
    return new URL(/^https?:\/\//i.test(link) ? link : `https://${link}`).hostname;
  } catch {
    return link;
  }
}

/** The friends the host can pick, from the circle without the host. */
export const planPeople = () => invitePeople(state.me?.circle?.members, null, state.me?.user?.id);

/** Friends picked, then the typed names that match nobody, marked as not in the circle. */
function whoText() {
  const picked = planPeople().filter((person) => state.inviteDraft.picked.has(person.id));
  const names = picked.map((person) => person.name).join(", ");
  const strangers = state.planOpen.unmatched || [];
  if (!strangers.length) return names || (state.planOpen.everyone ? C.rows.who.hint : "");
  return `${names ? `${names} + ` : ""}${strangers.join(", ")} ${C.notInCircle}`;
}

function repeatText() {
  const today = planDayRange(Date.now(), appTz()).today;
  return ruleSummary(repeatRule(state.repeatDraft, chosenPlanDay() || today), today);
}

/** The open row: the same dot and label, but its value is the editor itself. The chevron (onclick) closes it. */
function editRow({ key, field, id, onclick }) {
  return el("div", { id, class: "prow is-editing", role: "group", "aria-label": C.rows[key].label, "data-row": key, "data-f": field, "aria-expanded": "true" }, [
    el("span", { class: "prow-dot", "aria-hidden": "true" }),
    el("span", { class: "prow-label", text: C.rows[key].label }),
    ...inlineEditor(key),
    el("button", { class: "prow-close", type: "button", "aria-label": `Done with ${C.rows[key].label}`, onclick }, [icon("chevron")]),
  ]);
}

/** One row: a colour dot, its label, its value (muted hint while empty) and a chevron. The whole row is the button. While open it is the editor instead. */
function pickRow({ key, field, id, valueId, text, open, onclick, missing = !text, warn = false, label = C.rows[key].label }) {
  if (open) return editRow({ key, field, id, onclick });
  const hint = C.rows[key].hint;
  return el("button", {
    id,
    class: ["prow", missing ? "is-missing" : "", warn ? "is-warn" : ""].filter(Boolean).join(" "),
    type: "button",
    "data-row": key,
    "data-f": field,
    "aria-expanded": open ? "true" : "false",
    onclick,
  }, [
    el("span", { class: "prow-dot", "aria-hidden": "true" }),
    el("span", { class: "prow-label", text: label }),
    el("span", { id: valueId, class: "prow-value", text: text || hint }),
    text && missing ? el("span", { class: "prow-hint", text: hint }) : null,
    icon("chevron"),
  ]);
}

/** Opens or closes the place picker from the place row. */
function togglePlace() {
  const bag = state.planWhere;
  bag.whereOpen = !bag.whereOpen;
  if (!bag.whereOpen) bag.whereMap = false;
  render();
  if (bag.whereOpen) queueMicrotask(() => focusEditor("where-query"));
}

/** The title row: the title input, editable in place. Editing it changes the plan title. */
function titleRow() {
  const input = el("input", {
    id: "plan-card-title",
    class: "prow-input",
    type: "text",
    "aria-label": C.titleLabel,
    placeholder: C.rows.title.hint,
    maxlength: "80",
    autocomplete: "off",
    value: planTitle(),
    oninput: (event) => {
      state.planOpen.title = event.target.value;
      state.planOpen.touched.title = event.target.value.trim() !== "";
      if (state.planOpen.nameError && planTitle()) document.getElementById("plan-name-error")?.remove();
    },
  });
  return el("div", { class: "prow prow-title", "data-row": "title", "data-f": "title" }, [
    el("span", { class: "prow-dot", "aria-hidden": "true" }),
    el("label", { class: "prow-label", for: "plan-card-title", text: C.rows.title.label }),
    input,
  ]);
}

const noDay = () => !state.planDate && !state.planTime;

/** The row builders by key. */
const ROWS = {
  title: titleRow,
  when: () => pickRow({ key: "when", field: "when", id: "plan-card-edit-when", valueId: "plan-card-when", text: noDay() && !state.noteDraft && !state.planOpen.touched.time && !state.planOpen.touched.date ? "" : whenText(), missing: noDay(), open: isOpen("end"), onclick: () => flipFocus("end", "plan-date") }),
  repeat: () => pickRow({ key: "repeat", field: "when", id: "plan-row-repeat", text: repeatText(), open: isOpen("repeat"), onclick: () => flipFocus("repeat", "plan-repeat") }),
  place: () => pickRow({ key: "place", field: "place", id: "plan-row-place", valueId: "plan-card-place", text: state.planWhere.where.place, open: state.planWhere.whereOpen, onclick: togglePlace }),
  description: () => pickRow({ key: "description", field: "description", id: "plan-row-description", text: state.planDraft.description.trim(), open: isOpen("description"), onclick: () => flipFocus("description", "sheet-description") }),
  link: () => pickRow({ key: "link", field: "link", id: "plan-row-link", text: state.planDraft.link.trim() && linkHost(state.planDraft.link.trim()), open: isOpen("link"), onclick: () => flipFocus("link", "sheet-link") }),
  who: () => pickRow({ key: "who", field: "who", id: "plan-row-who", text: whoText(), warn: Boolean(state.planOpen.unmatched?.length), open: isOpen("who"), onclick: () => flipFocus("who", "invite-query") }),
};

/** The category dropdown pill: a manual choice, or the guess from the title. It opens the category field. */
export function categoryPill() {
  const choice = state.planDraft.category;
  const manual = choice && choice !== "auto" ? categoryOptions().find((option) => option.value === choice) : null;
  const guess = manual ? "" : guessCategory(planTitle()) || guessCategory(state.planDraft.description || "");
  const entry = CATEGORY_COPY.names[guess];
  const text = manual ? `${manual.emoji} ${manual.name}`.trim() : entry ? `${entry.emoji} ${entry.name}` : P.category;
  return el("button", {
    id: "plan-chip-category",
    class: "plan-pill",
    type: "button",
    "aria-expanded": isOpen("category") ? "true" : "false",
    onclick: () => flip("category"),
  }, [el("span", { class: "plan-pill-text", text }), el("span", { "aria-hidden": "true", text: "\u2304" })]);
}

/** The small photo chip. It opens the photo field. */
function photoChip() {
  return el("button", {
    id: "plan-card-photo",
    class: "plan-pill",
    type: "button",
    "aria-label": C.photoLabel,
    "aria-expanded": isOpen("photo") ? "true" : "false",
    onclick: () => flip("photo"),
  }, [icon("camera"), el("span", { class: "plan-pill-text", text: C.photoChip })]);
}

/** The list of rows, then the device location toggle, as one compact group. */
export function planRows() {
  return el("div", { id: "plan-card", class: "plan-rows", role: "group", "aria-label": C.cardLabel }, [
    ...Object.keys(ROWS).map((key) => ROWS[key]()),
    shareToggle(C.shareLocation),
  ]);
}

/** The small category and photo chips under the list, and the photo field when it is open. */
export function chipRow() {
  return el("div", { class: "plan-chips" }, [categoryPill(), photoChip()]);
}

/** The photo field, when the photo chip is on. */
export const photoEditor = () => (isOpen("photo") ? photoField(state.photoDraft, null, "plan", C.photoLabel) : null);

/** Repaints one row in place. A row that is open as an editor keeps its inputs, so typing there is never cut off. */
export function paintRow(key) {
  const row = document.querySelector(`[data-row="${key}"]`);
  if (row && !row.classList.contains("is-editing")) row.replaceWith(ROWS[key]());
}

/** Repaints the rows the text drives, the title input when its value changed, and the category chip. */
export function paintRows() {
  for (const key of Object.keys(ROWS)) if (key !== "title") paintRow(key);
  const title = document.getElementById("plan-card-title");
  if (title && title.value !== planTitle()) title.value = planTitle();
  document.getElementById("plan-chip-category")?.replaceWith(categoryPill());
}
