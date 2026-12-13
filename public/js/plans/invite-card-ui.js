import { appTz, el, icon, markEmpty } from "../lib.js";
import { render } from "../render.js";
import { state } from "../state.js";
import { PICK_DATE_ERROR, busyAtBlock, chosenPlanDay, paintBusyAt } from "../composer.js";
import { dayLabel, planDayRange } from "../when.js";
import { whereBlock } from "../where.js";
import { CATEGORY_COPY } from "./category-copy.js";
import { categoryField } from "./category-ui.js";
import { categoryOptions, guessCategory } from "./category-match.js";
import { cardFields } from "./invite-card-logic.js";
import { INVITE_CARD_COPY as C } from "./invite-card-copy.js";
import { PLAN_SHEET_COPY as P } from "./plan-sheet-copy.js";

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

/** One pill button: optional icon, text and extra node. `attrs` carries the aria state. */
export function pill({ id, iconName, text, cls = "", attrs = {}, extra = null, onclick }) {
  return el("button", { id, type: "button", class: `pchip ${cls}`.trim(), ...attrs, onclick }, [
    iconName ? icon(iconName) : null,
    el("span", { class: "pchip-text", text }),
    extra,
  ]);
}

/** Reads the typed text into the card: title, and the date, time and place the user has not set by hand. */
export function syncCard() {
  const open = state.planOpen;
  const here = state.planWhere.where;
  const next = cardFields(state.noteDraft, Date.now(), appTz(), {
    touched: open.touched,
    autoPlace: open.autoPlace,
    current: { date: state.planDate, time: state.planTime, place: here.place || "" },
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

/** The category chip: a manual choice, or the guess from the title with a small AUTO badge. */
function categoryChip() {
  const choice = state.planDraft.category;
  const manual = choice && choice !== "auto" ? categoryOptions().find((option) => option.value === choice) : null;
  const guess = manual ? "" : guessCategory(planTitle()) || guessCategory(state.planDraft.description || "");
  const entry = CATEGORY_COPY.names[guess];
  const text = manual ? `${manual.emoji} ${manual.name}`.trim() : entry ? `${entry.emoji} ${entry.name}` : P.category;
  return pill({
    id: "plan-chip-category",
    text,
    attrs: { "aria-expanded": isOpen("category") ? "true" : "false" },
    extra: entry ? el("span", { class: "pchip-auto", text: P.auto }) : null,
    onclick: () => flip("category"),
  });
}

/** Opens a native picker. Where showPicker is missing the input is focused and clicked instead. */
function openNative(id) {
  const input = document.getElementById(id);
  if (!input) return;
  try {
    input.showPicker();
  } catch {
    input.focus();
    input.click();
  }
}

/** The native date input behind the day chip. A past day is not refused here: it leaves the card on "Pick a day" and Add plan says why. */
function dateInput() {
  const range = planDayRange(Date.now(), appTz());
  return el("input", {
    id: "plan-date",
    class: "invite-native",
    type: "date",
    tabindex: "-1",
    "aria-label": "Date",
    min: range.min,
    max: range.max,
    value: state.planDate || "",
    onchange: (event) => {
      state.planDate = event.target.value;
      state.planOpen.touched.date = true;
      if (state.error === PICK_DATE_ERROR) state.error = "";
      render();
    },
  });
}

/** The native time input behind the time chip. Empty means any time; it repaints the busy hint as it changes. */
function timeInput() {
  return el("input", {
    id: "plan-time",
    class: "invite-native",
    type: "time",
    tabindex: "-1",
    "aria-label": "Time",
    value: state.planTime,
    "data-empty": state.planTime ? null : "true",
    oninput: (event) => {
      state.planTime = markEmpty(event.target).value;
      state.planOpen.touched.time = true;
      paintCard();
      paintBusyAt();
    },
  });
}

function dateChip() {
  const day = chosenPlanDay();
  return pill({
    id: "plan-card-date",
    iconName: "calendar",
    text: day ? dayLabel(day, planDayRange(Date.now(), appTz()).today) : C.pickDay,
    cls: day ? "" : "is-empty",
    onclick: () => openNative("plan-date"),
  });
}

function timeChip() {
  return pill({
    id: "plan-card-time",
    iconName: "clock",
    text: state.planTime || C.anyTime,
    cls: state.planTime ? "" : "is-empty",
    onclick: () => openNative("plan-time"),
  });
}

/** The "Any time" button, a small close mark next to a set time: it empties the time and keeps it empty while typing. */
function anyTimeButton() {
  if (!state.planTime) return null;
  return el("button", {
    id: "plan-any-time",
    class: "plan-any-time",
    type: "button",
    "aria-label": C.anyTime,
    title: C.anyTime,
    onclick: () => {
      state.planTime = "";
      state.planOpen.touched.time = true;
      paintCard();
      paintBusyAt();
    },
  }, [icon("close")]);
}

/** The place row of the card. It opens the place picker. */
function placeRow() {
  const place = state.planWhere.where.place;
  const bag = state.planWhere;
  return el("button", {
    id: "plan-card-place",
    class: place ? "invite-place" : "invite-place is-empty",
    type: "button",
    "aria-expanded": bag.whereOpen ? "true" : "false",
    onclick: () => {
      bag.whereOpen = !bag.whereOpen;
      if (!bag.whereOpen) bag.whereMap = false;
      render();
      if (bag.whereOpen) queueMicrotask(() => document.getElementById("where-query")?.focus());
    },
  }, [
    el("span", { class: "invite-place-text", text: place || C.pickPlace }),
    icon("chevron"),
  ]);
}

/** The title row: a button that puts the cursor back in the text input. */
function titleButton() {
  const title = planTitle();
  return el("button", {
    id: "plan-card-title",
    class: title ? "invite-title" : "invite-title is-empty",
    type: "button",
    text: title || C.titleEmpty,
    onclick: () => document.getElementById("sheet-note")?.focus(),
  });
}

/** The live invite card: title, category, day and time chips and the place. */
function inviteCard() {
  return el("div", { id: "plan-card", class: "invite-card", role: "group", "aria-label": C.cardLabel }, [
    titleButton(),
    el("div", { class: "pchips" }, [categoryChip()]),
    el("div", { class: "pchips invite-when" }, [dateChip(), timeChip(), anyTimeButton()]),
    placeRow(),
    dateInput(),
    timeInput(),
  ]);
}

/** Repaints only the card, so typing never rebuilds the text input. */
function paintCard() {
  document.getElementById("plan-card")?.replaceWith(inviteCard());
}

function nameError() {
  return state.planOpen.nameError ? el("p", { id: "plan-name-error", class: "time-error", role: "alert", text: C.nameFirst }) : null;
}

/** The one big text input. Typing fills the card and keeps the category guess current. */
function planInput() {
  return el("input", {
    id: "sheet-note",
    class: "plan-title",
    type: "text",
    "aria-label": C.inputLabel,
    placeholder: C.placeholder,
    maxlength: "160",
    autocomplete: "off",
    value: state.noteDraft,
    oninput: (event) => {
      state.noteDraft = event.target.value;
      const day = state.planDate;
      syncCard();
      if (state.planDate !== day && (isOpen("end") || isOpen("repeat"))) render();
      else { paintCard(); paintBusyAt(); }
      if (state.planOpen.nameError && planTitle()) {
        state.planOpen.nameError = false;
        document.getElementById("plan-name-error")?.remove();
      }
    },
  });
}

/** Repaints only the place row, so the card follows the place picker while its field is typed in. */
function paintPlaceRow() {
  document.getElementById("plan-card-place")?.replaceWith(placeRow());
}

/** The text input with its help line, then the card, the category list when open, and the place picker when open. */
export function inviteCardFields() {
  return [
    planInput(),
    el("p", { class: "help invite-help", text: C.help }),
    nameError(),
    el("div", { class: "invite-stack", oninput: (event) => { if (event.target.id === "where-query") paintPlaceRow(); } }, [
      inviteCard(),
      isOpen("category") ? categoryField(state.planDraft, "sheet-category") : null,
      state.planWhere.whereOpen ? whereBlock(state.planWhere) : null,
    ]),
    busyAtBlock(),
  ];
}
