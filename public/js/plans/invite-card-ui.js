import { appTz, el, markEmpty } from "../lib.js";
import { render } from "../render.js";
import { state } from "../state.js";
import { PICK_DATE_ERROR, busyAtBlock, chosenPlanDay, endBlock, paintBusyAt } from "../composer.js";
import { planDayRange } from "../when.js";
import { whereBlock } from "../where.js";
import { categoryField } from "./category-ui.js";
import { cardFields, noAuto, whoIds } from "./invite-card-logic.js";
import { parsePlanText } from "./plan-parse.js";
import { INVITE_CARD_COPY as C } from "./invite-card-copy.js";
import { chipRow, isOpen, paintRow, paintRows, photoEditor, planPeople, planRows, planTitle } from "./plan-rows-ui.js";

export { flip, isNowPlan, planTitle } from "./plan-rows-ui.js";

/** The sorted "id,id" string of the friends picked in the invite draft. */
const whoSig = () => [...state.inviteDraft.picked].sort().join(",");
const repeatSig = () => (state.repeatDraft.kind === "never" ? "" : state.repeatDraft.kind);

/** Reads the typed text into the rows: title, and every other field the user has not set by hand. */
export function syncCard() {
  const open = state.planOpen;
  const here = state.planWhere.where;
  const draft = state.planDraft;
  const next = cardFields(state.noteDraft, Date.now(), appTz(), {
    touched: open.touched,
    autoPlace: open.autoPlace,
    people: planPeople(),
    auto: open.auto || noAuto(),
    current: {
      title: open.title || "", date: state.planDate, time: state.planTime, place: here.place || "",
      description: draft.description, link: draft.link, repeat: repeatSig(), who: whoSig(),
    },
  });
  open.title = next.title;
  open.autoPlace = next.autoPlace;
  open.auto = next.auto;
  open.unmatched = next.unmatched;
  state.planDay = "pick";
  state.planDate = next.date;
  state.planTime = next.time;
  draft.description = next.description;
  draft.link = next.link;
  if (next.repeat !== repeatSig()) Object.assign(state.repeatDraft, { kind: next.repeat || "never", rule: null });
  if (next.who !== whoSig()) state.inviteDraft.picked = new Set(whoIds(next.who));
  if (next.place !== (here.place || "")) setTypedPlace(next.place);
}

/** Puts a place read from the text into the place picker's session, as if it was typed there. */
function setTypedPlace(place) {
  const bag = state.planWhere;
  bag.where = { mode: place ? "place" : "none", place, lat: null, lng: null, precise: false };
  bag.whereQuery = place;
  bag.whereAutofill = false;
}

const HL = { title: "title", date: "when", time: "when", repeat: "when", place: "place", description: "description", link: "link", who: "who" };

/** The spans as { start, end, field } runs: overlaps dropped, and neighbours of one field with only spaces between joined into one run. */
function runs(text, spans) {
  const out = [];
  for (const span of spans) {
    const last = out[out.length - 1];
    if (last && span.start < last.end) continue;
    if (last && last.field === HL[span.kind] && !text.slice(last.end, span.start).trim()) last.end = span.end;
    else out.push({ start: span.start, end: span.end, field: HL[span.kind] });
  }
  return out;
}

/** The typed text cut into plain pieces and <mark>s, one colour per field. It is the layer behind the text field. */
function mirrorNodes(text) {
  const out = [];
  let at = 0;
  for (const run of runs(text, parsePlanText(text, Date.now(), appTz(), planPeople()).spans)) {
    out.push(text.slice(at, run.start), el("mark", { class: `hl hl-${run.field}`, text: text.slice(run.start, run.end) }));
    at = run.end;
  }
  out.push(`${text.slice(at)}\n`);
  return out;
}

const paintMirror = () => document.getElementById("plan-mirror")?.replaceChildren(...mirrorNodes(state.noteDraft));

function nameError() {
  return state.planOpen.nameError ? el("p", { id: "plan-name-error", class: "time-error", role: "alert", text: C.nameFirst }) : null;
}

/** Writes the parsed fields into the page without a full render, so the text field keeps focus. */
function paintFields() {
  const date = document.getElementById("plan-date");
  if (date) date.value = state.planDate || "";
  const time = document.getElementById("plan-time");
  if (time) markEmpty(Object.assign(time, { value: state.planTime || "" }));
  const query = document.getElementById("where-query");
  if (query && query.value !== state.planWhere.whereQuery) query.value = state.planWhere.whereQuery || "";
  for (const [id, value] of [["sheet-description", state.planDraft.description], ["sheet-link", state.planDraft.link]]) {
    const field = document.getElementById(id);
    if (field && field.value !== value) field.value = value;
  }
  paintRows();
}

/** The values behind the open editors that the text can change: day, repeat and friends. */
const editorKey = () => [state.planDate, repeatSig(), whoSig()].join("|");

/** Typing in the text field: reads it into the rows live, repaints the highlights, the rows and the busy line. */
function onTyped(event) {
  const value = event.target.value.replace(/\s*\n\s*/g, " ");
  if (value !== event.target.value) event.target.value = value;
  state.noteDraft = value;
  const before = editorKey();
  syncCard();
  if (editorKey() !== before && (isOpen("repeat") || isOpen("who"))) render();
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

/** Sets the time by hand and repaints the when row and the busy line. */
function setTime(value) {
  state.planTime = value;
  state.planOpen.touched.time = true;
  paintRow("when");
  paintBusyAt();
}

/** The rows with what their buttons open under them: category, photo, When editor, place picker. */
function cardStack() {
  return [
    el("div", { class: "invite-stack", oninput: (event) => { if (event.target.id === "where-query") paintRow("place"); } }, [
      planRows(),
      chipRow(),
      busyAtBlock(),
      isOpen("category") ? categoryField(state.planDraft, "sheet-category") : null,
      photoEditor(),
      isOpen("end") ? whenEditor() : null,
      state.planWhere.whereOpen ? whereBlock(state.planWhere) : null,
    ]),
  ];
}

/** The text field, then the plan rows with their editors and the busy line. */
export function inviteCardFields() {
  return [textField(), ...cardStack(), nameError()].flat();
}
