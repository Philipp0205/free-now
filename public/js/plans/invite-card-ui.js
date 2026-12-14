import { appTz, el, icon, markEmpty } from "../lib.js";
import { render } from "../render.js";
import { state } from "../state.js";
import { PICK_DATE_ERROR, busyAtBlock, chosenPlanDay, endBlock, paintBusyAt } from "../composer.js";
import { planDayRange } from "../when.js";
import { whereBlock } from "../where.js";
import { CATEGORY_COPY } from "./category-copy.js";
import { categoryField } from "./category-ui.js";
import { categoryOptions, guessCategory } from "./category-match.js";
import { cardFields, planKind, whenLine } from "./invite-card-logic.js";
import { parsePlanText } from "./plan-parse.js";
import { INVITE_CARD_COPY as C } from "./invite-card-copy.js";
import { PLAN_SHEET_COPY as P } from "./plan-sheet-copy.js";
import { photoField } from "./event-photo-ui.js";

const isOpen = (key) => Boolean(state.planOpen[key]);

/** The title the typed text parsed to. This is what Add plan sends as the plan name. */
export function planTitle() {
  return state.planOpen.title || "";
}

/** Flips one inline part of the sheet and paints it. */
export function flip(key) {
  state.planOpen[key] = !state.planOpen[key];
  render();
}

/** Reads the typed text into the card: title, and the date, time and place the user has not set by hand. */
export function syncCard() {
  const open = state.planOpen;
  const here = state.planWhere.where;
  const next = cardFields(state.noteDraft, Date.now(), appTz(), {
    touched: open.touched,
    autoPlace: open.autoPlace,
    current: { title: open.title || "", date: state.planDate, time: state.planTime, place: here.place || "" },
  });
  open.title = next.title;
  open.autoPlace = next.autoPlace;
  state.planDay = "pick";
  state.planDate = next.date;
  state.planTime = next.time;
  if (next.place !== (here.place || "")) setTypedPlace(next.place);
}

/** Puts a place read from the text into the place picker's session, as if it was typed there. */
function setTypedPlace(place) {
  const bag = state.planWhere;
  bag.where = { mode: place ? "place" : "none", place, lat: null, lng: null, precise: false };
  bag.whereQuery = place;
  bag.whereAutofill = false;
}

/** The typed text cut into plain pieces and <mark>s over the parsed date, time and place. It is the layer behind the text field. */
function mirrorNodes(text) {
  const out = [];
  let at = 0;
  for (const span of parsePlanText(text, Date.now(), appTz()).spans) {
    if (span.start < at) continue;
    out.push(text.slice(at, span.start), el("mark", { class: `hl hl-${span.kind}`, text: text.slice(span.start, span.end) }));
    at = span.end;
  }
  out.push(`${text.slice(at)}\n`);
  return out;
}

const paintMirror = () => document.getElementById("plan-mirror")?.replaceChildren(...mirrorNodes(state.noteDraft));

function nameError() {
  return state.planOpen.nameError ? el("p", { id: "plan-name-error", class: "time-error", role: "alert", text: C.nameFirst }) : null;
}

/** Writes the parsed title, day, time and place into the fields on the page without a full render, so the text field keeps focus. */
function paintFields() {
  const title = document.getElementById("plan-card-title");
  if (title && title.value !== planTitle()) title.value = planTitle();
  const when = document.getElementById("plan-card-when");
  if (when) when.textContent = whenText();
  const date = document.getElementById("plan-date");
  if (date) date.value = state.planDate || "";
  const time = document.getElementById("plan-time");
  if (time) markEmpty(Object.assign(time, { value: state.planTime || "" }));
  const query = document.getElementById("where-query");
  if (query && query.value !== state.planWhere.whereQuery) query.value = state.planWhere.whereQuery || "";
  paintPlaceRow();
  document.getElementById("plan-chip-category")?.replaceWith(categoryPill());
}

/** Typing in the text field: reads it into the fields live, repaints the highlights, the fields and the busy line. */
function onTyped(event) {
  const value = event.target.value.replace(/\s*\n\s*/g, " ");
  if (value !== event.target.value) event.target.value = value;
  state.noteDraft = value;
  const day = state.planDate;
  syncCard();
  if (state.planDate !== day && isOpen("repeat")) render();
  else { paintMirror(); paintFields(); paintBusyAt(); }
  if (state.planOpen.nameError && planTitle()) {
    state.planOpen.nameError = false;
    document.getElementById("plan-name-error")?.remove();
  }
}

/** The one big text field: a transparent textarea over the highlight layer. Enter does not start a new line. */
function textField() {
  const area = el("textarea", {
    id: "sheet-note",
    class: "plan-text",
    rows: "2",
    "aria-label": C.inputLabel,
    placeholder: C.placeholder,
    maxlength: "160",
    autocomplete: "off",
    text: state.noteDraft,
    oninput: onTyped,
    onkeydown: (event) => {
      if (event.key === "Enter" && !event.isComposing) event.preventDefault();
    },
  });
  return el("div", { class: "plan-field" }, [el("div", { id: "plan-mirror", class: "plan-mirror", "aria-hidden": "true" }, mirrorNodes(state.noteDraft)), area]);
}

/** The category dropdown pill: a manual choice, or the guess from the title. It opens the category field. */
function categoryPill() {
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

/** The round camera button. It opens the photo field. */
function cameraButton() {
  return el("button", {
    id: "plan-card-photo",
    class: "plan-camera",
    type: "button",
    "aria-label": C.photoLabel,
    "aria-expanded": isOpen("photo") ? "true" : "false",
    onclick: () => flip("photo"),
  }, [icon("camera")]);
}

/** The big title input. Editing it changes the plan title. */
function titleInput() {
  return el("input", {
    id: "plan-card-title",
    class: "plan-card-title",
    type: "text",
    "aria-label": C.titleLabel,
    placeholder: C.titleEmpty,
    maxlength: "80",
    autocomplete: "off",
    value: planTitle(),
    oninput: (event) => {
      state.planOpen.title = event.target.value;
      state.planOpen.touched.title = event.target.value.trim() !== "";
      if (state.planOpen.nameError && planTitle()) document.getElementById("plan-name-error")?.remove();
    },
  });
}

/** The card line for the day and time: "Fri 18 Dec · 20:00", or "Now" for a now plan. */
function whenText() {
  if (isNowPlan()) return C.now;
  return whenLine(chosenPlanDay(), state.planTime) || C.pickDay;
}

/** True when the card's day and time make a now plan (a social), false for a scheduled plan. */
export function isNowPlan() {
  return planKind(state.planDate, state.planTime, Date.now(), appTz()) === "now";
}

/** A line of the card: a glyph, the text and a trailing control. */
function cardRow(glyph, textNode, control) {
  return el("div", { class: "plan-row" }, [el("span", { class: "plan-row-glyph", "aria-hidden": "true" }, [icon(glyph)]), textNode, control]);
}

function whenRow() {
  const edit = el("button", {
    id: "plan-card-edit-when",
    class: "plan-row-edit",
    type: "button",
    "aria-label": C.editWhen,
    "aria-expanded": isOpen("end") ? "true" : "false",
    onclick: () => flip("end"),
  }, [icon("edit")]);
  return cardRow("calendar", el("span", { id: "plan-card-when", class: "plan-row-text", text: whenText() }), edit);
}

/** Opens or closes the place picker from the place row. */
function togglePlace() {
  const bag = state.planWhere;
  bag.whereOpen = !bag.whereOpen;
  if (!bag.whereOpen) bag.whereMap = false;
  render();
  if (bag.whereOpen) queueMicrotask(() => document.getElementById("where-query")?.focus());
}

/** The place row of the card: the place and a pencil. Both open the place picker. */
function placeRow() {
  const bag = state.planWhere;
  const place = bag.where.place;
  const button = el("button", {
    id: "plan-card-place",
    class: place ? "plan-row-main" : "plan-row-main is-empty",
    type: "button",
    "aria-expanded": bag.whereOpen ? "true" : "false",
    onclick: togglePlace,
  }, [el("span", { class: "plan-row-text", text: place || C.pickPlace })]);
  const edit = el("button", {
    id: "plan-card-edit-place",
    class: "plan-row-edit",
    type: "button",
    "aria-label": C.editPlace,
    "aria-expanded": bag.whereOpen ? "true" : "false",
    onclick: togglePlace,
  }, [icon("edit")]);
  return cardRow("map", button, edit);
}

/** The gradient plan card: category and camera, title, day and time, place. */
function planCard() {
  return el("div", { id: "plan-card", class: "plan-card", role: "group", "aria-label": C.cardLabel }, [
    el("div", { class: "plan-card-top" }, [categoryPill(), cameraButton()]),
    titleInput(),
    whenRow(),
    placeRow(),
  ]);
}

/** The When editor: the date and time inputs and the End time block. */
function whenEditor() {
  const range = planDayRange(Date.now(), appTz());
  const date = el("input", {
    id: "plan-date", class: "sheet-control", type: "date", min: range.min, max: range.max, value: state.planDate || "",
    onchange: (event) => {
      state.planDate = event.target.value;
      state.planOpen.touched.date = true;
      if (state.error === PICK_DATE_ERROR) state.error = "";
      render();
    },
  });
  const time = el("input", {
    id: "plan-time", class: "sheet-control", type: "time", value: state.planTime, "data-empty": state.planTime ? null : "true",
    oninput: (event) => setTime(markEmpty(event.target).value),
  });
  const clear = el("button", { id: "plan-any-time", class: "btn ghost", type: "button", text: "Any time", onclick: () => { setTime(""); time.value = ""; markEmpty(time); } });
  return el("div", { id: "plan-when-editor", class: "sheet-group plan-when" }, [
    el("label", { class: "sheet-group" }, [el("span", { class: "sheet-label", text: "Date" }), date]),
    el("label", { class: "sheet-group" }, [el("span", { class: "sheet-label", text: "Time" }), time]),
    clear,
    endBlock(true),
  ]);
}

/** Sets the time by hand and repaints the card line and the busy line. */
function setTime(value) {
  state.planTime = value;
  state.planOpen.touched.time = true;
  const line = document.getElementById("plan-card-when");
  if (line) line.textContent = whenText();
  paintBusyAt();
}

/** Repaints only the place row, so the card follows the place picker while its field is typed in. */
function paintPlaceRow() {
  document.getElementById("plan-card-place")?.closest(".plan-row")?.replaceWith(placeRow());
}

/** The card with what its buttons open under it: category, photo, When editor, place picker. */
function cardStack() {
  return [
    el("div", { class: "invite-stack", oninput: (event) => { if (event.target.id === "where-query") paintPlaceRow(); } }, [
      planCard(),
      busyAtBlock(),
      isOpen("category") ? categoryField(state.planDraft, "sheet-category") : null,
      isOpen("photo") ? photoField(state.photoDraft, null, "plan", C.photoLabel) : null,
      isOpen("end") ? whenEditor() : null,
      state.planWhere.whereOpen ? whereBlock(state.planWhere) : null,
    ]),
  ];
}

/** The text field, then the card with its editors and the busy line. */
export function inviteCardFields() {
  return [textField(), ...cardStack(), nameError()].flat();
}
