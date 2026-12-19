import { state } from "../state.js";
import { api, refresh } from "../session.js";
import { render } from "../render.js";
import { avatar } from "../avatars.js";
import { el, run } from "../lib.js";
import { PICK_DATE_ERROR, planDayBlock, planTimeError, saveOnlyFromButton, sheetField } from "../composer.js";
import { closeSheet } from "../sheets.js";
import { canManageEvent } from "../cards.js";
import { PROPOSE_COPY as COPY } from "./propose-date-copy.js";
import { proposeBody, proposeDraft } from "./propose-date.js";

/** Opens the Propose new date sheet for a plan. */
export function openProposeDate(plan) {
  state.proposeDraft = proposeDraft(plan);
  state.cardMenu = null;
  state.sheet = "propose-date";
  render();
}

/** The card line under the plan when guests have proposed other dates. */
export function proposalsLine(plan) {
  const count = plan.proposals?.length || 0;
  if (!count) return null;
  return el("p", { class: "plan-circles", text: count === 1 ? COPY.one : COPY.many(count) });
}

/** The details block listing pending proposals. Only the host or an admin gets Accept and Dismiss. */
export function proposalsBlock(plan) {
  if (!plan.proposals?.length) return null;
  const manage = canManageEvent(plan);
  const decide = (proposal, action) => run(async () => {
    await api(`/api/plans/${plan.id}/proposals/${proposal.userId}/${action}`, { method: "POST" });
    await refresh({ initial: true });
  });
  return el("div", { class: "proposal-block" }, [
    el("h3", { class: "members-title", text: COPY.block }),
    el("div", { class: "list" }, plan.proposals.map((proposal) => el("div", { class: "proposal-row" }, [
      el("div", { class: "guest-row" }, [
        avatar(proposal),
        el("div", { class: "reply-line" }, [
          el("span", { text: COPY.line(proposal) }),
          proposal.note ? el("p", { class: "proposal-note", text: proposal.note }) : null,
        ]),
      ]),
      manage ? el("div", { class: "proposal-actions" }, [
        el("button", { class: "btn", type: "button", text: COPY.accept, onclick: () => { void decide(proposal, "accept"); } }),
        el("button", { class: "btn ghost", type: "button", text: COPY.dismiss, onclick: () => { void decide(proposal, "dismiss"); } }),
      ]) : null,
    ]))),
  ]);
}

export function proposeDateSheet() {
  const draft = state.proposeDraft;
  if (!draft) return el("div");
  return el("div", {}, [
    el("button", { class: "scrim", type: "button", "aria-label": "Close", onclick: closeSheet }),
    el("form", { class: "sheet", role: "dialog", "aria-label": COPY.title, novalidate: "", ...saveOnlyFromButton(sendProposal) }, [
      el("div", { class: "sheet-head" }, [
        el("div", { class: "grabber" }),
        el("h2", { text: COPY.title }),
        el("p", { class: "help", text: COPY.help }),
      ]),
      el("div", { class: "sheet-scroll" }, [
        el("div", { class: "sheet-form" }, [
          planDayBlock(draft, "propose"),
          el("label", { class: "sheet-group" }, [
            el("span", { class: "sheet-label", text: COPY.time }),
            el("input", {
              id: "propose-time",
              class: "sheet-control",
              type: "time",
              value: draft.time,
              oninput: (event) => { draft.time = event.target.value; },
            }),
            planTimeError(),
          ]),
          sheetField(COPY.note, "propose-note", draft.note, (value) => { draft.note = value; }, { maxlength: "140", placeholder: COPY.notePlaceholder }),
        ]),
      ]),
      el("div", { class: "sheet-dock stack" }, [
        el("button", { class: "btn", type: "submit", text: draft.busy ? COPY.sending : COPY.send, disabled: draft.busy }),
        el("button", { class: "btn ghost", type: "button", text: COPY.cancel, onclick: closeSheet }),
      ]),
    ]),
  ]);
}

async function sendProposal(event) {
  event.preventDefault();
  const draft = state.proposeDraft;
  if (!draft || draft.busy) return;
  const body = proposeBody(draft);
  if (!body) {
    state.error = PICK_DATE_ERROR;
    render();
    return;
  }
  draft.busy = true;
  await run(async () => {
    try {
      await api(`/api/plans/${draft.id}/proposals`, { method: "POST", body });
    } catch (error) {
      draft.busy = false;
      throw error;
    }
    state.proposeDraft = null;
    state.sheet = null;
    await refresh({ initial: true });
    state.error = COPY.sent;
  });
}
