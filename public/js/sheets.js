import { emptyWhereSession, state } from "./state.js";
import { destroyWhereMap, shareToggle } from "./map-card.js";
import { render, savedTabScroll } from "./render.js";
import { abortHero, closeHero, closeHeroCard } from "./sheet-hero.js";
import { notificationsSheet, pushSheet } from "./push-install.js";
import { memberSheet } from "./members.js";
import { adminEditSheet, arrivalSheet, descriptionField, eventDetailSheet, linkField, shareCirclesSheet } from "./event-sheets.js";
import { feedbackSheet, resetFeedback, whatsNewSheet } from "./whats-new-ui.js";
import { defaultCurrentWhere, stopWhereSearch, whereBlock, whereFromSocial } from "./where.js";
import { clock, appTz, copyText, el, markEmpty, mySocial, ttlLabel } from "./lib.js";
import { busyAtBlock, endBlock, endSocial, enterPlanMode, friendsSummary, laterTimeChosen, offeringTomorrow, onCreatePlan, onFree, paintBusyAt, paintSummary, planDateField, planHeading, planThrough, planTimeError, repeatBlock, saveOnlyFromButton, sheetField, timeBlock, whenBlock } from "./composer.js";
import { circleNameSheet, joinLinkSheet } from "./circles.js";
import { cancelSheetLeaving, sheetLeaving } from "./sheet-out.js";
import { noteReminderClosed, paymentReminderSheet } from "./payment-reminder-ui.js";
import { endFromItem } from "./plans/event-end.js";
import { emptyInvites, invitePeople, invitesFromItem } from "./plans/private-event.js";
import { inviteField } from "./plans/private-event-ui.js";
import { emptyRepeat } from "./plans/repeat-rule.js";
import { categoryField } from "./plans/category-ui.js";
import { draftHasPhoto, releaseDraft, resetPhotoDraft } from "./plans/event-photo-draft.js";
import { photoField } from "./plans/event-photo-ui.js";
import { foldedSummary, hasFoldedValue } from "./plans/more-options.js";
import { moreOptions } from "./plans/more-options-ui.js";
import { planSummaryGroup } from "./plans/plan-summary-ui.js";
import { askSheet } from "./plans/availability-poll-ui.js";

export function sheet() {
  if (state.sheet === "new-circle") return circleNameSheet();
  if (state.sheet === "join-circle") return joinLinkSheet();
  if (state.sheet === "notifications") return notificationsSheet();
  if (state.sheet === "member") return memberSheet();
  if (state.sheet === "admin-edit") return adminEditSheet();
  if (state.sheet === "event-detail") return eventDetailSheet();
  if (state.sheet === "arrival") return arrivalSheet();
  if (state.sheet === "share-circles") return shareCirclesSheet();
  if (state.sheet === "push") return pushSheet();
  if (state.sheet === "whats-new") return whatsNewSheet();
  if (state.sheet === "feedback") return feedbackSheet();
  if (state.sheet === "payment-reminder") return paymentReminderSheet();
  if (state.sheet === "availability-poll") return askSheet();
  if (state.sheet === "action") {
    return el("div", {}, [
      el("button", { class: "scrim", type: "button", "aria-label": "Close", onclick: closeSheet }),
      el("div", { class: "sheet", role: "dialog", "aria-label": "Create" }, [
        el("div", { class: "sheet-head" }, [el("div", { class: "grabber" })]),
        el("div", { class: "actions" }, [
          el("button", { class: "action", type: "button", text: "I'm free now", onclick: () => openSheet("free") }),
          el("button", { class: "action", type: "button", text: "Plan", onclick: () => openSheet("plan") }),
          el("button", { class: "action", type: "button", text: "Cancel", onclick: closeSheet }),
        ]),
      ]),
    ]);
  }
  const planning = state.sheet === "plan";
  const editing = !planning && Boolean(mySocial());
  const later = !planning && state.whenMode === "later";
  const ttl = ttlLabel(state.meta?.socialTtlMs ?? 7200000);
  return el("div", {}, [
    el("button", { class: "scrim", type: "button", "aria-label": "Close", onclick: closeSheet }),
    el("form", { class: "sheet", role: "dialog", novalidate: planning ? "" : null, ...saveOnlyFromButton((event) => (state.sheet === "plan" ? onCreatePlan(event) : onFree(event))) }, [
      el("div", { class: "sheet-head" }, [
        el("div", { class: "grabber" }),
        el("div", { class: "sheet-intro" }, [
          el("h2", { text: planning ? planHeading() : editing ? "Update" : later ? (offeringTomorrow() ? "Free tomorrow" : "Free later today") : "Free now" }),
          el("p", {
            class: "help",
            text: planning
              ? `Friends can join. It stays up through ${planThrough()}.`
              : later
                ? `Friends get a push now, and a reminder when it starts. It then lasts ${ttl}.`
                : `Friends in your circle get a push. This lasts ${ttl}.`,
          }),
          !planning && (state.me?.circles || []).length > 1
            ? el("p", { class: "posting-to", text: `Posting to ${state.me.circle?.name || "this circle"}` })
            : null,
        ]),
      ]),
      el("div", { class: "sheet-scroll" }, [
        el("div", { class: "sheet-form" }, planning ? planFields() : freeFields()),
      ]),
      el("div", { class: "sheet-dock stack" }, [
        planning ? null : el("p", { class: "sheet-summary", text: friendsSummary() }),
        el("button", {
          class: "btn",
          type: "submit",
          text: planning ? "Add plan" : editing ? "Update" : later ? "I'm free later" : "I'm free",
          disabled: later && !laterTimeChosen(),
        }),
        !planning && mySocial()
          ? el("button", { class: "btn ghost", type: "button", text: "End", onclick: () => endSocial(mySocial()) })
          : null,
      ]),
    ]),
  ]);
}

/** The name field of both create sheets. It also repaints the live "Friends get" line and the plan summary. */
function noteField(planning) {
  return sheetField(planning ? "Plan" : "Note (optional)", "sheet-note", state.noteDraft, (value) => {
    state.noteDraft = value;
    paintSummary();
  }, {
    placeholder: planning ? "Amanda's inviting everyone for free tacos" : "Rooftop coffee??",
    maxlength: "80",
  });
}

/** The plan time input with its optional label. */
function planTimeField() {
  return el("label", { class: "sheet-group" }, [
    el("span", { class: "sheet-label", text: "Time (optional)" }),
    el("input", {
      id: "plan-time",
      class: "sheet-control",
      type: "time",
      value: state.planTime,
      "data-empty": state.planTime ? null : "true",
      oninput: (event) => {
        state.planTime = markEmpty(event.target).value;
        paintBusyAt();
      },
    }),
    planTimeError(),
  ]);
}

/** The fields of the Plan sheet, top to bottom. Nothing is folded away. */
function planFields() {
  const people = invitePeople(state.me?.circle?.members, null, state.me?.user?.id);
  return [
    whenBlock(),
    planSummaryGroup([noteField(true), planDateField(), planTimeField(), endBlock(true)]),
    busyAtBlock(),
    whereBlock(state.planWhere),
    shareToggle("Use my location"),
    descriptionField(state.planDraft, "sheet-description"),
    linkField(state.planDraft, "sheet-link"),
    categoryField(state.planDraft, "sheet-category"),
    photoField(state.photoDraft, null, "plan"),
    repeatBlock(),
    inviteField(state.inviteDraft, people),
  ];
}

/** What the folded fields of the Free now sheet hold right now, for the More options summary and the open-on-its-own check. */
function foldedValues() {
  const mine = mySocial();
  return {
    hasPhoto: draftHasPhoto(state.photoDraft, mine),
    end: state.endDraft,
    invites: state.inviteDraft,
    people: invitePeople(state.me?.circle?.members, mine, state.me?.user?.id),
  };
}

/** The fields of the Free now sheet, with its More options row: photo, end and who it is for. */
function freeFields() {
  const values = foldedValues();
  return [
    whenBlock(),
    timeBlock(),
    busyAtBlock(),
    noteField(false),
    whereBlock(state),
    moreOptions([
      photoField(state.photoDraft, mySocial(), "social"),
      endBlock(false),
      inviteField(state.inviteDraft, values.people),
    ], foldedSummary(values)),
  ];
}

export function openSheet(name, { planDate = "", pollId = "" } = {}) {
  state.sheet = name;
  state.planPollId = pollId;
  state.error = "";
  if (name === "free" || name === "plan") {
    state.noteDraft = mySocial()?.note ?? "";
    state.where = whereFromSocial(mySocial());
    state.whereQuery = state.where.place;
    state.whereAutofill = false;
    state.whereOpen = false;
    state.whereResults = [];
    stopWhereSearch(state);
    state.whereHint = "";
    state.whereMap = false;
    const mine = mySocial();
    const upcoming = mine?.startsAt && mine.startsAt > Date.now();
    state.whenMode = upcoming ? "later" : "now";
    state.startChoice = upcoming ? clock(mine.startsAt) : "";
  }
  if (name === "free" || name === "plan") {
    state.placeDraft = "";
    state.planTime = "";
    state.endDraft = endFromItem(name === "free" ? mySocial() : null, appTz());
    state.inviteDraft = name === "free" ? invitesFromItem(mySocial()) : emptyInvites();
    state.repeatDraft = emptyRepeat();
    state.planDraft = { description: "", link: "" };
    state.photoDraft = resetPhotoDraft(state.photoDraft);
    state.planDay = "pick";
    state.planDate = name === "plan" ? planDate : "";
    state.planWhere = emptyWhereSession();
    state.moreOpen = name === "free" && hasFoldedValue(foldedValues());
    state.planSummaryOpen = name === "plan" && Boolean(state.planDate || state.planTime || state.endDraft.until || state.endDraft.day);
  }
  if (name === "plan") {
    state.noteDraft = "";
    enterPlanMode();
  }
  state.focusSheet = false;
  render();
  if (name === "free" && state.where.mode === "none") void defaultCurrentWhere();
}

export function closeSheet() {
  abortHero();
  // The event sheet shrinks into its card when that is on screen; any other sheet slides down from where it is.
  // The state below closes at once either way.
  const detail = state.sheet === "event-detail" ? state.eventDetail : null;
  const hero = closeHeroCard(detail, savedTabScroll(state.tab));
  if (hero) cancelSheetLeaving();
  if (state.sheet && !hero) sheetLeaving(document.querySelector(".sheet:not(.gif-sheet)"));
  if (state.sheet === "feedback" && state.feedbackSent) resetFeedback();
  if (state.sheet === "whats-new") state.whatsNewView = null;
  if (state.sheet === "event-detail") state.eventDetail = null;
  if (state.sheet === "arrival") state.arrivalPick = null;
  if (state.sheet === "share-circles") state.shareCircles = null;
  if (state.sheet === "payment-reminder") noteReminderClosed();
  if (state.sheet === "availability-poll") state.pollDraft = null;
  state.planPollId = "";
  if (state.sheet === "admin-edit" && state.adminEdit?.photo) releaseDraft(state.adminEdit.photo);
  state.cardMenu = null;
  state.sheet = null;
  state.whereMap = false;
  if (state.planWhere) state.planWhere.whereMap = false;
  if (state.adminEdit) state.adminEdit.whereMap = false;
  destroyWhereMap();
  if (hero) closeHero(detail, render);
  else render();
}

export function sheetIsOpen() {
  return Boolean(state.sheet || state.chatGif || state.chatPoll || state.chatBill || state.confirm || state.onboarding || state.joinInstall || state.installSheet || state.installOpen || state.installSteps);
}

function confirmActions(nodes) {
  const kids = [];
  for (const node of nodes) {
    if (!node) continue;
    if (kids.length) kids.push(el("div", { class: "sheet-gap" }));
    kids.push(node);
  }
  return el("div", { class: "stack" }, kids);
}

export function liftSheetToast() {
  const toast = document.querySelector(".toast");
  if (!(toast instanceof HTMLElement)) return;
  const action = document.querySelector(".sheet-dock .btn");
  if (!(action instanceof HTMLElement)) {
    toast.style.bottom = "";
    return;
  }
  const origin = window.visualViewport?.offsetTop ?? 0;
  const top = action.getBoundingClientRect().top + origin;
  toast.style.bottom = `${Math.ceil(window.innerHeight - top + 12)}px`;
}

export function confirmSheet() {
  const pending = state.confirm;
  if (!pending) return el("div");
  return el("div", {}, [
    el("button", {
      class: "scrim",
      type: "button",
      "aria-label": "Cancel",
      onclick: () => {
        state.confirm = null;
        render();
      },
    }),
    el("div", { class: "sheet sheet-confirm", role: "dialog", "aria-modal": "true", "aria-label": pending.title }, [
      el("div", { class: "sheet-head" }, [
        el("div", { class: "grabber" }),
        el("h2", { text: pending.title }),
      ]),
      el("p", { class: "help sheet-body", text: pending.body }),
      pending.extra ? el("div", { class: "sheet-extra" }, [pending.extra]) : null,
      pending.copy ? el("p", { class: "code-block", text: pending.copy }) : null,
      confirmActions([
        pending.copy
          ? el("button", {
              class: "btn secondary",
              type: "button",
              text: "Copy",
              onclick: () => copyText(pending.copy, "Recovery code copied"),
            })
          : null,
        el("button", {
          class: pending.confirmClass || "btn danger",
          type: "button",
          text: pending.confirmLabel,
          onclick: () => {
            const action = pending.action;
            state.confirm = null;
            render();
            void action();
          },
        }),
        el("button", {
          class: "btn ghost",
          type: "button",
          text: "Cancel",
          onclick: () => {
            state.confirm = null;
            render();
          },
        }),
      ]),
    ]),
  ]);
}
