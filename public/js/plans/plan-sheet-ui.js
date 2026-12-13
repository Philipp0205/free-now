import { el } from "../lib.js";
import { render } from "../render.js";
import { state } from "../state.js";
import { endBlock, repeatBlock } from "../composer.js";
import { setShareLocation } from "../map-card.js";
import { descriptionField, linkField } from "../event-sheets.js";
import { draftHasPhoto } from "./event-photo-draft.js";
import { photoField } from "./event-photo-ui.js";
import { invitePeople } from "./private-event.js";
import { inviteField } from "./private-event-ui.js";
import { INVITE_CARD_COPY as C } from "./invite-card-copy.js";
import { PLAN_SHEET_COPY as P } from "./plan-sheet-copy.js";
import { inviteCardFields, flip, pill, syncCard } from "./invite-card-ui.js";
import { initialExtras, noTouched } from "./invite-card-logic.js";

const isOpen = (key) => Boolean(state.planOpen[key]);

/** What each extra holds now, so its chip looks selected. */
function hasValue(key) {
  if (key === "description") return Boolean(state.planDraft.description);
  if (key === "link") return Boolean(state.planDraft.link);
  if (key === "end") return Boolean(state.endDraft.until || state.endDraft.day);
  if (key === "repeat") return state.repeatDraft.kind !== "never";
  if (key === "photo") return draftHasPhoto(state.photoDraft, null);
  return state.inviteDraft.picked.size > 0;
}

/** An outlined "+" chip that reveals its field. It looks filled while the field is shown or has a value. */
function extraChip(key) {
  const shown = isOpen(key);
  return pill({
    id: `plan-add-${key}`,
    text: C.extras[key],
    cls: shown || hasValue(key) ? "add on" : "add",
    attrs: { "aria-expanded": shown ? "true" : "false" },
    extra: el("span", { class: "pchip-plus", "aria-hidden": "true", text: "+" }),
    onclick: () => flip(key),
  });
}

function shareChip() {
  const on = state.shareLocation;
  return pill({
    id: "plan-add-share",
    text: C.extras.share,
    cls: on ? "add on" : "add",
    attrs: { "aria-pressed": on ? "true" : "false" },
    extra: el("span", { class: "pchip-plus", "aria-hidden": "true", text: "+" }),
    onclick: () => { setShareLocation(!on); render(); },
  });
}

/** The row of small "More" chips under the card. */
function extraChips() {
  return el("div", { class: "pchips plan-extras", role: "group", "aria-label": C.moreLabel }, [
    ...["description", "link", "repeat", "end", "who", "photo"].map(extraChip),
    shareChip(),
  ]);
}

/** The extras that are open, in chip order, under the chips. */
function openExtras() {
  const people = invitePeople(state.me?.circle?.members, null, state.me?.user?.id);
  return [
    isOpen("description") ? descriptionField(state.planDraft, "sheet-description") : null,
    isOpen("link") ? linkField(state.planDraft, "sheet-link") : null,
    isOpen("repeat") ? repeatBlock() : null,
    isOpen("end") ? endBlock(true) : null,
    isOpen("who") ? inviteField(state.inviteDraft, people) : null,
    isOpen("photo") ? photoField(state.photoDraft, null, "plan", C.extras.photo) : null,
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
  };
  syncCard();
}

/** The body of the Plan for later tab: the text input and the invite card, then the extras. */
export function planFields() {
  return [
    ...inviteCardFields(),
    extraChips(),
    ...openExtras(),
  ];
}

/** The dock: one Add plan button. */
export function planDock() {
  return [el("button", { class: "btn", type: "submit", text: P.addPlan })];
}
