import { appTz, el, icon } from "../lib.js";
import { state } from "../state.js";
import { chosenPlanDay, repeatBlock } from "../composer.js";
import { descriptionField, linkField } from "../event-sheets.js";
import { planDayRange } from "../when.js";
import { shareToggle } from "../map-card.js";
import { repeatRule } from "./repeat-rule.js";
import { ruleSummary } from "./repeat-copy.js";
import { invitePeople } from "./private-event.js";
import { inviteField } from "./private-event-ui.js";
import { INVITE_CARD_COPY as C } from "./invite-card-copy.js";
import { PLAN_SHEET_COPY as P } from "./plan-sheet-copy.js";
import { inviteCardFields, flip, syncCard, toText } from "./invite-card-ui.js";
import { initialExtras, noTouched } from "./invite-card-logic.js";

const isOpen = (key) => Boolean(state.planOpen[key]);

/** The host of the link, or the link itself when it does not parse. */
function linkHost(link) {
  try {
    return new URL(/^https?:\/\//i.test(link) ? link : `https://${link}`).hostname;
  } catch {
    return link;
  }
}

/** What each More row shows in grey: the value now, or its empty word. */
function rowValue(key) {
  const draft = state.planDraft;
  if (key === "description") return draft.description.trim() || C.add;
  if (key === "link") return draft.link.trim() ? linkHost(draft.link.trim()) : C.add;
  if (key === "repeat") return ruleSummary(repeatRule(state.repeatDraft, chosenPlanDay() || planDayRange(Date.now(), appTz()).today)) || C.never;
  const picked = state.inviteDraft.picked.size;
  return picked ? C.people(picked) : state.me?.circle?.name || "";
}

/** One More row: icon, label, current value, chevron. It toggles its editor under the list. */
function moreRow(key) {
  const row = C.rows[key];
  return el("button", {
    id: `plan-row-${key}`,
    class: "more-row",
    type: "button",
    "aria-expanded": isOpen(key) ? "true" : "false",
    onclick: () => flip(key),
  }, [
    el("span", { class: "more-row-icon", "aria-hidden": "true" }, [icon(row.icon)]),
    el("span", { class: "more-row-label", text: row.label }),
    el("span", { class: "more-row-value", text: rowValue(key) }),
    icon("chevron"),
  ]);
}

/** The grouped list card of More rows under the plan card, then the device location toggle. */
function moreList() {
  return el("div", { class: "more-list", role: "group", "aria-label": C.moreLabel }, [
    ...["description", "link", "repeat", "who"].map(moreRow),
    shareToggle(C.shareLocation),
  ]);
}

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
    title: "",
    card: false,
  };
  syncCard();
}

/** The sheet head text: "New plan" with its (?) help button and hint, or "Free now" for a live social being updated. */
export function sheetTitle() {
  const planning = state.sheet === "plan";
  return el("div", { class: "sheet-intro sheet-tabs-head" }, [
    el("div", { class: "plan-title-row" }, [
      el("h2", { text: planning ? P.planTitle : P.sheetTitle, onclick: planning ? toText : null, "data-no-sheet-drag": planning ? "" : null }),
      planning ? helpButton() : null,
    ]),
    planning ? el("p", { class: "help plan-intro", text: P.planSubtitle }) : null,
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

/** The plain-words panel of how the text is read. Shown at the top of the form while the (?) is on. */
function helpPanel() {
  if (!isOpen("help")) return null;
  return el("div", { id: "plan-help-panel", class: "plan-help", role: "note" }, [
    el("strong", { text: P.helpTitle }),
    el("ul", {}, P.helpLines.map((line) => el("li", { text: line }))),
  ]);
}

/** The body of the plan sheet: the help panel, the text field or the plan card, then the More rows and the open editors. */
export function planFields() {
  return [
    helpPanel(),
    ...inviteCardFields(),
    moreList(),
    ...openExtras(),
  ];
}

/** The dock: one Add plan button. */
export function planDock() {
  return [el("button", { class: "btn", type: "submit", text: P.addPlan })];
}
