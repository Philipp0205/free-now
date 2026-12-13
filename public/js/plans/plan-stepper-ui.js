import { el, icon } from "../lib.js";
import { render } from "../render.js";
import { state } from "../state.js";
import { PICK_DATE_ERROR, chosenPlanDay, planThrough } from "../composer.js";
import { sheetTitleTabs } from "./free-now-tabs.js";
import { PLAN_SHEET_COPY as C } from "./plan-sheet-copy.js";
import { PLAN_STEPS, canAdvance, nextStep, prevStep, stepHeaderText } from "./plan-sheet-logic.js";

/** Where focus lands after a step change: the step's first field. */
const FIRST_FIELD = { 1: "#sheet-note", 2: "#plan-date", 3: "#sheet-description" };

/** Moves to `step`: repaints, scrolls the sheet body to the top and focuses the first field without scrolling the page. */
export function goStep(step) {
  state.planStep = step;
  state.planOpen.nameError = false;
  if (state.error === PICK_DATE_ERROR) state.error = "";
  render();
  for (const node of document.querySelectorAll(".sheet, .sheet-scroll")) node.scrollTop = 0;
  document.querySelector(`form.sheet ${FIRST_FIELD[step]}`)?.focus({ preventScroll: true });
}

/** Validates the current step, then goes to the next one. A missing name or date stays on the step and says why. */
export function advance() {
  const step = state.planStep;
  if (!canAdvance(step, state.noteDraft)) {
    state.planOpen.nameError = true;
    render();
    document.getElementById("sheet-note")?.focus({ preventScroll: true });
    return;
  }
  if (step === 2 && !chosenPlanDay()) {
    state.error = PICK_DATE_ERROR;
    render();
    return;
  }
  goStep(nextStep(step));
}

/** The step text, with Back on steps 2 and 3. Step 1 has no close button: the sheet has the scrim and grabber. */
function topRow() {
  const back = state.planStep === 1 ? null : el("button", {
    id: "plan-step-nav",
    class: "plan-nav",
    type: "button",
    "aria-label": C.back,
    onclick: () => goStep(prevStep(state.planStep)),
  }, [icon("back")]);
  return el("div", { class: "plan-top" }, [
    back,
    el("span", { class: "plan-top-text", text: stepHeaderText(state.planStep, state.noteDraft) }),
  ]);
}

/** The 3 segment bar, filled up to the current step. */
function progressBar() {
  const segments = Array.from({ length: PLAN_STEPS }, (_, index) => el("span", { class: index < state.planStep ? "plan-seg on" : "plan-seg" }));
  return el("div", {
    class: "plan-progress",
    role: "progressbar",
    "aria-valuemin": "1",
    "aria-valuemax": String(PLAN_STEPS),
    "aria-valuenow": String(state.planStep),
    "aria-label": C.progress(state.planStep, PLAN_STEPS),
  }, segments);
}

function stepHelp() {
  if (state.planStep === 1) return C.help(planThrough());
  return state.planStep === 3 ? C.step3Help : "";
}

/** The head of the Plan for later tab: title and tabs, back row on steps 2 and 3, progress bar, step heading and help. */
export function planHead() {
  const help = stepHelp();
  return [
    sheetTitleTabs(),
    topRow(),
    progressBar(),
    el("div", { class: "sheet-intro plan-intro" }, [
      el("h2", { id: "plan-step-heading", text: C.headings[state.planStep] }),
      help ? el("p", { class: "help", text: help }) : null,
    ]),
  ];
}

/** The dock buttons: Next on steps 1 and 2 (with Add plan now under it on step 2), Add plan on step 3. */
export function planDock() {
  if (state.planStep === PLAN_STEPS) return [el("button", { class: "btn", type: "submit", text: C.addPlan })];
  const next = el("button", { id: "plan-next", class: "btn", type: "button", text: C.next, onclick: advance });
  if (state.planStep === 1) return [next];
  return [next, el("button", { id: "plan-add-now", class: "btn ghost", type: "submit", text: C.addPlanNow })];
}
