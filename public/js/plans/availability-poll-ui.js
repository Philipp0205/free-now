import { state } from "../state.js";
import { api, refresh } from "../session.js";
import { render } from "../render.js";
import { avatar } from "../avatars.js";
import { appTz, el, markEmpty, run } from "../lib.js";
import { planDayRange } from "../when.js";
import { openSheet, closeSheet } from "../sheets.js";
import { saveOnlyFromButton } from "../composer.js";
import { AP_COPY } from "./availability-poll-copy.js";
import { AP_TITLE_MAX, canAddOption, emptyPollDraft, pollBody, pollDraftError, toggledVotes } from "./availability-poll-logic.js";

/** The "Ask when people are free" text link of the Free now sheet. It opens the ask sheet in the circle on screen. */
export function askLink() {
  return el("button", { id: "ask-when-free", class: "when-other", type: "button", text: AP_COPY.link, onclick: openAskSheet });
}

/** Opens the ask sheet with a fresh draft. */
export function openAskSheet() {
  state.pollDraft = emptyPollDraft();
  openSheet("availability-poll");
}

function optionRow(row, index) {
  const range = planDayRange(Date.now(), appTz());
  const n = index + 1;
  return el("div", { class: "ap-row" }, [
    el("input", {
      class: "sheet-control", type: "date", "aria-label": AP_COPY.dateLabel(n), min: range.min, max: range.max, value: row.date,
      oninput: (event) => { row.date = event.target.value; },
    }),
    el("input", {
      class: "sheet-control", type: "time", "aria-label": AP_COPY.timeLabel(n), value: row.time, "data-empty": row.time ? null : "true",
      oninput: (event) => { row.time = markEmpty(event.target).value; },
    }),
  ]);
}

async function onAsk(event) {
  event.preventDefault();
  const draft = state.pollDraft;
  const problem = pollDraftError(draft, planDayRange(Date.now(), appTz()).today);
  if (problem) {
    state.error = problem;
    render();
    return;
  }
  await run(async () => {
    await api(`/api/circles/${state.me.circle.id}/availability-polls`, { method: "POST", body: pollBody(draft) });
    state.sheet = null;
    state.pollDraft = null;
    await refresh({ initial: true });
  });
}

/** The ask sheet: title, one date and time row per option, Add option and the Ask button. */
export function askSheet() {
  const draft = state.pollDraft || emptyPollDraft();
  const several = (state.me?.circles || []).length > 1;
  return el("div", {}, [
    el("button", { class: "scrim", type: "button", "aria-label": "Close", onclick: closeSheet }),
    el("form", { class: "sheet", role: "dialog", "aria-label": AP_COPY.sheetTitle, ...saveOnlyFromButton(onAsk) }, [
      el("div", { class: "sheet-head" }, [
        el("div", { class: "grabber" }),
        el("div", { class: "sheet-intro" }, [
          el("h2", { text: AP_COPY.sheetTitle }),
          el("p", { class: "help", text: AP_COPY.sheetHelp }),
          several ? el("p", { class: "posting-to", text: AP_COPY.asking(state.me.circle?.name || "this circle") }) : null,
        ]),
      ]),
      el("div", { class: "sheet-scroll" }, [
        el("div", { class: "sheet-form" }, [
          el("label", { class: "sheet-group" }, [
            el("span", { class: "sheet-label", text: AP_COPY.titleLabel }),
            el("input", {
              id: "ap-title", class: "sheet-control", type: "text", autocomplete: "off", maxlength: String(AP_TITLE_MAX),
              placeholder: AP_COPY.titlePlaceholder, value: draft.title, oninput: (event) => { draft.title = event.target.value; },
            }),
          ]),
          ...draft.options.map((row, index) => el("div", { class: "sheet-group" }, [
            el("span", { class: "sheet-label", text: AP_COPY.optionLabel(index + 1) }),
            optionRow(row, index),
          ])),
          canAddOption(draft)
            ? el("button", { id: "ap-add", class: "when-other", type: "button", text: AP_COPY.addOption, onclick: () => { draft.options.push({ date: "", time: "" }); render(); } })
            : null,
        ]),
      ]),
      el("div", { class: "sheet-dock stack" }, [el("button", { class: "btn", type: "submit", text: AP_COPY.submit })]),
    ]),
  ]);
}

async function onVote(poll, option) {
  await run(async () => {
    await api(`/api/availability-polls/${poll.id}/votes`, { method: "PUT", body: { optionIds: toggledVotes(poll, option.id) } });
    await refresh({ initial: true });
  });
}

/** Opens the plan sheet on this option's day and time. The poll closes only when that plan is saved. */
function makePlan(poll, option) {
  openSheet("plan", { planDate: option.date, pollId: poll.id });
  state.planTime = option.time || "";
  state.planSummaryOpen = true;
  render();
}

const AP_FACES = 4;

/** A small overlapping stack of voter faces for the row, up to AP_FACES then "+N". Null with no votes. */
function voters(option) {
  if (!option.count) return null;
  const faces = option.voters.slice(0, AP_FACES).map((person) => avatar(person, 20));
  const extra = option.voters.length - AP_FACES;
  if (extra > 0) faces.push(el("span", { class: "avatar avatar-more", text: `+${extra}` }));
  return el("span", { class: "avatars ap-voters", "aria-hidden": "true" }, faces);
}

function optionBlock(poll, option) {
  const when = option.time ? `${option.whenLabel} · ${option.time}` : option.whenLabel;
  const names = option.voters.map((person) => person.name);
  return el("div", { class: "ap-option", "data-option": String(option.id) }, [
    el("button", {
      class: option.mine ? "ap-pick on" : "ap-pick", type: "button", "aria-pressed": option.mine ? "true" : "false",
      "aria-label": AP_COPY.rowLabel(when, option.count, names), title: names.join(", ") || null,
      onclick: () => { void onVote(poll, option); },
    }, [
      el("span", { class: "ap-when", text: when }),
      el("span", { class: "ap-tally" }, [voters(option), el("span", { class: "ap-count", text: AP_COPY.votes(option.count) })]),
    ]),
    poll.mine ? el("button", { class: "btn secondary ap-plan", type: "button", text: AP_COPY.makePlan, onclick: () => makePlan(poll, option) }) : null,
  ]);
}

const optionWhen = (option) => (option.time ? `${option.whenLabel} · ${option.time}` : option.whenLabel);

/** The slim row of a voted poll: title, the user's picked dates and the total votes. Tap to expand. */
function pollSummary(poll) {
  const title = poll.title || AP_COPY.cardTitle;
  const picked = poll.options.filter((option) => option.mine).map(optionWhen).join(", ");
  const votes = AP_COPY.votes(poll.options.reduce((sum, option) => sum + option.count, 0));
  return el("article", { class: "ap-card ap-collapsed", "data-poll": poll.id }, [
    el("button", {
      class: "ap-summary", type: "button", "aria-expanded": "false", "aria-label": AP_COPY.summaryLabel(title, picked, votes),
      onclick: () => { state.expandedPolls.add(poll.id); render(); },
    }, [
      el("strong", { class: "ap-summary-title", text: title }),
      el("span", { class: "ap-summary-picked", text: picked }),
      el("span", { class: "ap-summary-votes", text: votes }),
    ]),
  ]);
}

function pollCard(poll) {
  if (poll.options.some((option) => option.mine) && !state.expandedPolls.has(poll.id)) return pollSummary(poll);
  const name = poll.mine ? "You ask" : AP_COPY.cardKicker(state.me.circle?.members?.find((member) => member.id === poll.creatorId)?.name || "Someone");
  return el("article", { class: "ap-card", "data-poll": poll.id }, [
    el("p", { class: "ap-kicker", text: name }),
    el("h3", { class: "ap-title", text: poll.title || AP_COPY.cardTitle }),
    poll.mine ? null : el("p", { class: "ap-hint", text: AP_COPY.cardHint }),
    ...poll.options.map((option) => optionBlock(poll, option)),
  ]);
}

/** The open polls of the circle on screen, as cards for the top of Now. Null when there are none. */
export function pollCards() {
  const polls = state.availabilityPolls.filter((poll) => poll.circleId === state.me?.circle?.id);
  return polls.length ? el("div", { class: "cards ap-cards" }, polls.map(pollCard)) : null;
}
