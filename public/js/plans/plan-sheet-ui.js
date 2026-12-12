import { el, icon, markEmpty } from "../lib.js";
import { render } from "../render.js";
import { state } from "../state.js";
import { busyAtBlock, chooseWhen, endBlock, paintBusyAt, planDateInput, planTimeError, repeatBlock } from "../composer.js";
import { setShareLocation } from "../map-card.js";
import { whereBlock } from "../where.js";
import { descriptionField, linkField } from "../event-sheets.js";
import { CATEGORY_COPY } from "./category-copy.js";
import { categoryField } from "./category-ui.js";
import { categoryOptions, guessCategory } from "./category-match.js";
import { photoField } from "./event-photo-ui.js";
import { invitePeople } from "./private-event.js";
import { inviteField } from "./private-event-ui.js";
import { PLAN_SHEET_COPY as C } from "./plan-sheet-copy.js";
import { advance } from "./plan-stepper-ui.js";
import { audienceLabel, initialPlanOpen } from "./plan-sheet-logic.js";

const isOpen = (key) => Boolean(state.planOpen[key]);

/** Flips one inline part of the sheet and paints it. */
function flip(key) {
  state.planOpen[key] = !state.planOpen[key];
  render();
}

/** One pill button: optional icon, text and extra node. `attrs` carries the aria state. */
function pill({ id, iconName, text, cls = "", attrs = {}, extra = null, onclick }) {
  return el("button", { id, type: "button", class: `pchip ${cls}`.trim(), ...attrs, onclick }, [
    iconName ? icon(iconName) : null,
    el("span", { class: "pchip-text", text }),
    extra,
  ]);
}

/** The category chip: a manual choice, or the guess from the title with a small AUTO badge. */
function categoryChip() {
  const choice = state.planDraft.category;
  const manual = choice && choice !== "auto" ? categoryOptions().find((option) => option.value === choice) : null;
  const guess = manual ? "" : guessCategory(state.noteDraft) || guessCategory(state.planDraft.description || "");
  const entry = CATEGORY_COPY.names[guess];
  const text = manual ? `${manual.emoji} ${manual.name}`.trim() : entry ? `${entry.emoji} ${entry.name}` : C.category;
  return pill({
    id: "plan-chip-category",
    text,
    attrs: { "aria-expanded": isOpen("category") ? "true" : "false" },
    extra: entry ? el("span", { class: "pchip-auto", text: C.auto }) : null,
    onclick: () => flip("category"),
  });
}

function paintCategoryChip() {
  document.getElementById("plan-chip-category")?.replaceWith(categoryChip());
}

/** The big inline title. It keeps the draft and the category guess current without a full render. Enter goes to step 2. */
function titleInput() {
  return el("input", {
    id: "sheet-note",
    class: "plan-title",
    type: "text",
    "aria-label": C.nameLabel,
    placeholder: C.namePlaceholder,
    maxlength: "80",
    autocomplete: "off",
    value: state.noteDraft,
    oninput: (event) => {
      state.noteDraft = event.target.value;
      paintCategoryChip();
      if (state.planOpen.nameError && state.noteDraft.trim()) {
        state.planOpen.nameError = false;
        document.getElementById("plan-name-error")?.remove();
      }
    },
    onkeydown: (event) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      advance();
    },
  });
}

function nameError() {
  return state.planOpen.nameError ? el("p", { id: "plan-name-error", class: "time-error", role: "alert", text: C.nameFirst }) : null;
}

/** The "Date" field: a visible label over the native date input. */
function dateRow() {
  return el("div", { class: "sheet-group" }, [
    el("label", { class: "sheet-label", for: "plan-date", text: C.dateLabel }),
    planDateInput(),
  ]);
}

/** The native time input. Empty means any time; it repaints the busy hint as it changes. */
function timeInput() {
  return el("input", {
    id: "plan-time",
    class: "sheet-control",
    type: "time",
    value: state.planTime,
    "data-empty": state.planTime ? null : "true",
    oninput: (event) => {
      state.planTime = markEmpty(event.target).value;
      paintBusyAt();
    },
  });
}

/** The "Any time" text button next to the Time label: it empties the time input. */
function anyTimeButton() {
  return el("button", {
    id: "plan-any-time",
    class: "plan-any-time",
    type: "button",
    text: C.anyTime,
    onclick: () => {
      state.planTime = "";
      render();
    },
  });
}

/** The "Time" field: label with the Any time button, the native time input, and the time error. */
function timeRow() {
  return el("div", { class: "sheet-group" }, [
    el("div", { class: "plan-time-head" }, [
      el("label", { class: "sheet-label", for: "plan-time", text: C.timeLabel }),
      anyTimeButton(),
    ]),
    timeInput(),
    planTimeError(),
  ]);
}

/** The When panel: the native Date and Time inputs. */
function whenPanel() {
  return el("div", { class: "when-panel", id: "plan-when-panel" }, [dateRow(), timeRow()]);
}

/** What each optional field holds now, so its chip looks selected. */
function hasValue(key) {
  if (key === "end") return Boolean(state.endDraft.until || state.endDraft.day);
  if (key === "repeat") return state.repeatDraft.kind !== "never";
  return state.inviteDraft.picked.size > 0;
}

/** An outlined "+" chip that reveals its field. It looks filled while the field is shown or has a value. */
function addChip(key, text, iconName = null) {
  const shown = isOpen(key);
  const filled = shown || hasValue(key);
  return pill({
    id: `plan-add-${key}`,
    iconName,
    text,
    cls: filled ? "add on" : "add",
    attrs: { "aria-expanded": shown ? "true" : "false" },
    extra: iconName ? null : el("span", { class: "pchip-plus", "aria-hidden": "true", text: "+" }),
    onclick: () => flip(key),
  });
}

function shareChip() {
  const on = state.shareLocation;
  return pill({
    id: "plan-add-share",
    text: C.add.share,
    cls: on ? "add on" : "add",
    attrs: { "aria-pressed": on ? "true" : "false" },
    extra: el("span", { class: "pchip-plus", "aria-hidden": "true", text: "+" }),
    onclick: () => { setShareLocation(!on); render(); },
  });
}

function addChips() {
  const audience = audienceLabel(state.inviteDraft.picked.size);
  return [
    addChip("end", C.add.end),
    addChip("repeat", C.add.repeat),
    addChip("who", audience, "people"),
    shareChip(),
  ];
}

/** The optional fields that are open, in chip order, under the chips of step 3. */
function openFields() {
  const people = invitePeople(state.me?.circle?.members, null, state.me?.user?.id);
  return [
    isOpen("end") ? endBlock(true) : null,
    isOpen("repeat") ? repeatBlock() : null,
    isOpen("who") ? inviteField(state.inviteDraft, people) : null,
  ];
}

/** Starts the open parts of the sheet from what the drafts already hold, and goes back to step 1. */
export function resetPlanOpen() {
  state.planStep = 1;
  state.planOpen = initialPlanOpen({
    endUntil: state.endDraft.until,
    endDay: state.endDraft.day,
    repeatKind: state.repeatDraft.kind,
    invited: state.inviteDraft.picked.size,
  });
}

/** Step 1, "What's the plan?": title, category chip and its field, photo. */
function stepWhat() {
  return [
    el("button", { id: "plan-free-instead", class: "plan-free-instead", type: "button", text: C.freeInstead, onclick: () => chooseWhen("now") }),
    titleInput(),
    nameError(),
    el("div", { class: "pchips" }, [categoryChip()]),
    isOpen("category") ? categoryField(state.planDraft, "sheet-category") : null,
    photoField(state.photoDraft, null, "plan", C.photoLabel),
  ];
}

/** Step 2, "When and where?": the When panel, who is busy then, and the place. */
function stepWhenWhere() {
  return [whenPanel(), busyAtBlock(), whereBlock(state.planWhere)];
}

/** Step 3, "Anything else?": description and link, then the chips for repeat, end time, who can see and sharing the location. */
function stepDetails() {
  return [
    descriptionField(state.planDraft, "sheet-description"),
    linkField(state.planDraft, "sheet-link"),
    el("div", { class: "pchips" }, addChips()),
    ...openFields(),
  ];
}

const STEPS = { 1: stepWhat, 2: stepWhenWhere, 3: stepDetails };

/** The fields of the New plan sheet for the current step. */
export function planFields() {
  return STEPS[state.planStep]();
}
