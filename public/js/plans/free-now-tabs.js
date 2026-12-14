import { el } from "../lib.js";
import { render } from "../render.js";
import { state } from "../state.js";
import { PICK_DATE_ERROR, TIME_LATER_ERROR, chooseWhen, enterPlanMode } from "../composer.js";
import { resetPlanOpen } from "./plan-sheet-ui.js";
import { toText } from "./invite-card-ui.js";
import { PLAN_SHEET_COPY as C } from "./plan-sheet-copy.js";

/** Switches the create sheet to the Plan for later tab, keeping what was typed. */
function openPlanTab() {
  if (state.error === PICK_DATE_ERROR || state.error === TIME_LATER_ERROR) state.error = "";
  enterPlanMode();
  resetPlanOpen();
  state.focusSheet = true;
  render();
}

function tab(id, text, on, onclick) {
  return el("button", { id, class: on ? "on" : "", type: "button", role: "tab", "aria-selected": on ? "true" : "false", text, onclick });
}

/** The sheet title ("Free now", or "New plan" with its hint) and the [Now] [Plan for later] tabs, shared by the free and plan sheets. */
export function sheetTitleTabs() {
  const planning = state.sheet === "plan";
  return el("div", { class: "sheet-intro sheet-tabs-head" }, [
    el("h2", { text: planning ? C.planTitle : C.sheetTitle }),
    planning ? el("p", { class: "help plan-intro", text: C.planSubtitle }) : null,
    el("div", { class: "segment", role: "tablist", "aria-label": C.tabsLabel }, [
      tab("sheet-tab-now", C.tabNow, !planning, () => { if (planning) chooseWhen("now"); }),
      tab("sheet-tab-plan", C.tabPlan, planning, () => { if (!planning) openPlanTab(); else if (state.planOpen.card) toText(); }),
    ]),
  ]);
}
