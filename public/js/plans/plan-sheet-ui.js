import { el } from "../lib.js";
import { state } from "../state.js";
import { repeatBlock } from "../composer.js";
import { descriptionField, linkField } from "../event-sheets.js";
import { invitePeople } from "./private-event.js";
import { inviteField } from "./private-event-ui.js";
import { PLAN_SHEET_COPY as P } from "./plan-sheet-copy.js";
import { inviteCardFields, flip, syncCard } from "./invite-card-ui.js";
import { initialExtras, noAuto, noTouched } from "./invite-card-logic.js";

const isOpen = (key) => Boolean(state.planOpen[key]);

/** The editors of the rows that are open, in row order, under the list. */
function openExtras() {
  const people = invitePeople(state.me?.circle?.members, null, state.me?.user?.id);
  return [
    isOpen("description") ? descriptionField(state.planDraft, "sheet-description") : null,
    isOpen("link") ? linkField(state.planDraft, "sheet-link") : null,
    isOpen("repeat") ? repeatBlock() : null,
    isOpen("who") ? inviteField(state.inviteDraft, people) : null,
  ];
}

/** Starts the sheet from what the drafts already hold: extras with a value open, hand set date and time kept, no typed text yet. */
export function resetPlanOpen() {
  state.planOpen = {
    ...initialExtras({
      description: state.planDraft.description,
      link: state.planDraft.link,
      endUntil: state.endDraft.until,
      endDay: state.endDraft.day,
      repeatKind: state.repeatDraft.kind,
      invited: state.inviteDraft.picked.size,
    }),
    touched: { ...noTouched(), date: Boolean(state.planDate), time: Boolean(state.planTime) },
    autoPlace: "",
    auto: noAuto(),
    title: "",
  };
  syncCard();
}

/** The sheet head text: "New plan" with its (?) help button, subtitle and help panel, or "Free now" for a live social being updated. */
export function sheetTitle() {
  const planning = state.sheet === "plan";
  return el("div", { class: planning ? "sheet-intro sheet-tabs-head is-plan" : "sheet-intro sheet-tabs-head" }, [
    el("div", { class: "plan-title-row" }, [
      el("h2", { text: planning ? P.planTitle : P.sheetTitle }),
      planning ? helpButton() : null,
    ]),
    planning ? el("p", { class: "help plan-intro", text: P.planSubtitle }) : null,
    planning ? helpPanel() : null,
  ]);
}

/** The small (?) next to the title. It opens the explanation under the head. */
function helpButton() {
  return el("button", {
    id: "plan-help",
    class: "plan-help-btn",
    type: "button",
    "aria-label": P.helpLabel,
    "aria-expanded": isOpen("help") ? "true" : "false",
    onclick: () => flip("help"),
  }, ["?"]);
}

/** The plain-words panel of how the text is read. Shown in the sheet head while the (?) is on. */
function helpPanel() {
  if (!isOpen("help")) return null;
  return el("div", { id: "plan-help-panel", class: "plan-help", role: "note" }, [
    el("strong", { text: P.helpTitle }),
    el("ul", {}, P.helpLines.map((line) => el("li", { text: line }))),
  ]);
}

/** The body of the plan sheet: the text field, the plan rows under it, then the open editors. */
export function planFields() {
  return [
    ...inviteCardFields(),
    ...openExtras(),
  ];
}

/** The dock: one Add plan button. */
export function planDock() {
  return [el("button", { class: "btn", type: "submit", text: P.addPlan })];
}
