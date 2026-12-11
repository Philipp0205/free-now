import { appTz, el, icon, markEmpty } from "../lib.js";
import { render } from "../render.js";
import { state } from "../state.js";
import { planDayRange } from "../when.js";
import { busyAtBlock, chooseWhen, endBlock, paintBusyAt, PICK_DATE_ERROR, planDateInput, planTimeError, repeatBlock } from "../composer.js";
import { setShareLocation } from "../map-card.js";
import { whereBlock, wherePayload } from "../where.js";
import { descriptionField, linkField } from "../event-sheets.js";
import { CATEGORY_COPY } from "./category-copy.js";
import { categoryField } from "./category-ui.js";
import { categoryOptions, guessCategory } from "./category-match.js";
import { draftHasPhoto } from "./event-photo-draft.js";
import { photoField } from "./event-photo-ui.js";
import { invitePeople } from "./private-event.js";
import { inviteField } from "./private-event-ui.js";
import { PLAN_SHEET_COPY as C } from "./plan-sheet-copy.js";
import { TIME_PRESETS, audienceLabel, dateChipLabel, dayTiles, initialPlanOpen, mergedChipLabel, pickTileText, timeChipLabel, timeChoice } from "./plan-sheet-logic.js";

const isOpen = (key) => Boolean(state.planOpen[key]);

/** Flips one inline part of the sheet and paints it. */
function flip(key) {
  state.planOpen[key] = !state.planOpen[key];
  render();
}

const today = () => planDayRange(Date.now(), appTz()).today;

/** One pill button: optional icon, text and extra node. `attrs` carries the aria state. */
function pill({ id, iconName, text, cls = "", attrs = {}, extra = null, onclick }) {
  return el("button", { id, type: "button", class: `pchip ${cls}`.trim(), ...attrs, onclick }, [
    iconName ? icon(iconName) : null,
    el("span", { class: "pchip-text", text }),
    extra,
  ]);
}

/** The date and time chips, or the one merged chip with the pink outline while the When panel is open. */
function whenChips() {
  if (isOpen("when")) {
    return [pill({
      id: "plan-chip-when",
      iconName: "calendar",
      text: mergedChipLabel(state.planDate, state.planTime, today()),
      cls: "open",
      attrs: { "aria-expanded": "true", "aria-controls": "plan-when-panel" },
      onclick: () => flip("when"),
    })];
  }
  const attrs = { "aria-expanded": "false" };
  return [
    pill({ id: "plan-chip-date", iconName: "calendar", text: dateChipLabel(state.planDate, today()), attrs, onclick: () => flip("when") }),
    pill({ id: "plan-chip-time", iconName: "clock", text: timeChipLabel(state.planTime), attrs, onclick: () => flip("when") }),
  ];
}

/** Redraws the merged chip text while the custom time changes. */
function paintWhenChip() {
  document.getElementById("plan-chip-when")?.replaceWith(...whenChips());
}

function placeChip() {
  const place = wherePayload(state.planWhere).place;
  return pill({
    id: "plan-chip-place",
    iconName: "map",
    text: place || C.where,
    attrs: { "aria-label": C.placeLabel(place), "aria-expanded": isOpen("place") ? "true" : "false" },
    onclick: () => flip("place"),
  });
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

/** The big inline title. It keeps the draft and the category guess current without a full render. */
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
    },
  });
}

/** One tile of the When panel. */
function tile({ cls, label, selected, onclick, kids }) {
  return el("button", { type: "button", class: selected ? `wp-tile ${cls} on` : `wp-tile ${cls}`, "aria-label": label, "aria-pressed": selected ? "true" : "false", onclick }, kids);
}

function pickDay(date) {
  state.planDate = date;
  state.planOpen.pick = false;
  if (state.error === PICK_DATE_ERROR) state.error = "";
  render();
}

function dayRow() {
  const { tiles, pickSelected } = dayTiles(today(), state.planDate);
  const showInput = isOpen("pick") || pickSelected;
  const days = tiles.map((day) => tile({
    cls: "wp-day",
    label: day.name,
    selected: day.selected,
    onclick: () => pickDay(day.date),
    kids: [el("span", { class: "wp-wd", text: day.weekday }), el("span", { class: "wp-num", text: String(day.day) })],
  }));
  days.push(tile({
    cls: "wp-day wp-pick",
    label: "Pick date",
    selected: pickSelected,
    onclick: () => flip("pick"),
    kids: [icon("calendar"), el("span", { class: "wp-wd", text: pickSelected ? pickTileText(state.planDate) : C.pick })],
  }));
  return el("div", { class: "wp-group" }, [
    el("span", { class: "wp-label", id: "plan-day-label", text: C.dayLabel }),
    el("div", { class: "wp-days", role: "group", "aria-labelledby": "plan-day-label" }, days),
    showInput ? planDateInput() : null,
  ]);
}

function setTime(time) {
  state.planTime = time;
  state.planOpen.custom = false;
  render();
}

/** The existing custom time input, with the same handlers as before. */
function customTimeInput() {
  return el("input", {
    id: "plan-time",
    class: "sheet-control",
    type: "time",
    "aria-label": C.customTimeLabel,
    value: state.planTime,
    "data-empty": state.planTime ? null : "true",
    oninput: (event) => {
      state.planTime = markEmpty(event.target).value;
      paintBusyAt();
      paintWhenChip();
    },
  });
}

function timeRow() {
  const choice = timeChoice(state.planTime, isOpen("custom"));
  const plain = (text, on, onclick) => tile({ cls: "wp-time", label: text, selected: on, onclick, kids: [text] });
  const tiles = [
    plain(C.anyTime, choice === "any", () => setTime("")),
    ...TIME_PRESETS.map((time) => plain(time, choice === time, () => setTime(time))),
    plain(C.custom, choice === "custom", () => { state.planOpen.custom = true; render(); }),
    plain(C.plusEnd, isOpen("end"), () => flip("end")),
  ];
  return el("div", { class: "wp-group" }, [
    el("span", { class: "wp-label", id: "plan-time-label", text: C.timeLabel }),
    el("div", { class: "wp-times", role: "group", "aria-labelledby": "plan-time-label" }, tiles),
    choice === "custom" ? customTimeInput() : null,
    planTimeError(),
  ]);
}

/** The When panel: Day tiles and the Time grid, inline under the chips. */
function whenPanel() {
  return el("div", { class: "when-panel", id: "plan-when-panel" }, [dayRow(), timeRow()]);
}

/** What each optional field holds now, so its chip looks selected. */
function hasValue(key) {
  if (key === "end") return Boolean(state.endDraft.until || state.endDraft.day);
  if (key === "repeat") return state.repeatDraft.kind !== "never";
  if (key === "link") return Boolean(state.planDraft.link);
  if (key === "note") return Boolean(state.planDraft.description);
  if (key === "photo") return draftHasPhoto(state.photoDraft, null);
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
    addChip("link", C.add.link),
    addChip("note", C.add.note),
    addChip("photo", C.add.photo),
    addChip("who", audience, "people"),
    shareChip(),
  ];
}

/** The optional fields that are open, in chip order, under the Add row. */
function openFields() {
  const people = invitePeople(state.me?.circle?.members, null, state.me?.user?.id);
  return [
    isOpen("end") ? endBlock(true) : null,
    isOpen("repeat") ? repeatBlock() : null,
    isOpen("link") ? linkField(state.planDraft, "sheet-link") : null,
    isOpen("note") ? descriptionField(state.planDraft, "sheet-description") : null,
    isOpen("photo") ? photoField(state.photoDraft, null, "plan") : null,
    isOpen("who") ? inviteField(state.inviteDraft, people) : null,
  ];
}

/** Starts the open parts of the sheet from what the drafts already hold. `pollDate` is a date the sheet was opened with. */
export function resetPlanOpen(pollDate = "") {
  state.planOpen = initialPlanOpen({
    pollDate,
    endUntil: state.endDraft.until,
    endDay: state.endDraft.day,
    repeatKind: state.repeatDraft.kind,
    link: state.planDraft.link,
    description: state.planDraft.description,
    hasPhoto: draftHasPhoto(state.photoDraft, null),
    invited: state.inviteDraft.picked.size,
  });
}

/** The fields of the Plan sheet: title, chips, busy hint, inline panels, then the Add row. */
export function planFields() {
  return [
    el("button", { id: "plan-free-instead", class: "plan-free-instead", type: "button", text: C.freeInstead, onclick: () => chooseWhen("now") }),
    titleInput(),
    el("div", { class: "pchips" }, [...whenChips(), placeChip(), categoryChip()]),
    busyAtBlock(),
    isOpen("when") ? whenPanel() : null,
    isOpen("place") ? whereBlock(state.planWhere) : null,
    isOpen("category") ? categoryField(state.planDraft, "sheet-category") : null,
    el("div", { class: "plan-divider", role: "separator" }),
    el("span", { class: "plan-add-label", text: C.addLabel }),
    el("div", { class: "pchips" }, addChips()),
    ...openFields(),
  ];
}
