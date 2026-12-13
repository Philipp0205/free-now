import { el } from "../lib.js";
import { state } from "../state.js";
import { closeSheet } from "../sheets.js";
import { mascotOfCircle } from "../home/mascots.js";
import { TACO_COPY } from "./taco-copy.js";
import { stageArt } from "./taco-ui.js";

/** One row of the stage list: the taco with that stage's gear, its name and the "here" tag on the current one. */
function stageRow(entry, current) {
  const here = entry.level === current;
  return el("li", { class: `taco-level-row${here ? " current" : ""}`, "aria-current": here ? "true" : null }, [
    stageArt(entry, 56),
    el("div", { class: "taco-level-text" }, [el("span", { class: "taco-level-name", text: entry.name })]),
    here ? el("span", { class: "taco-badge", text: TACO_COPY.currentTag }) : null,
  ]);
}

/** The sheet opened from the circle taco panel: every stage of the circle's taco. */
export function tacoSheet() {
  const heat = state.me?.circle?.heat;
  if (!heat?.rules) return el("div");
  const label = mascotOfCircle(state.me?.circle).label;
  const title = TACO_COPY.sheetTitle(label);
  return el("div", {}, [
    el("button", { class: "scrim", type: "button", "aria-label": "Close", onclick: closeSheet }),
    el("div", { class: "sheet taco-sheet", role: "dialog", "aria-label": title }, [
      el("div", { class: "sheet-head" }, [
        el("div", { class: "grabber" }),
        el("h2", { text: title }),
        el("p", { class: "help", text: TACO_COPY.sheetIntro(label) }),
      ]),
      el("div", { class: "sheet-scroll" }, [
        el("ul", { class: "taco-levels" }, heat.rules.levels.map((entry) => stageRow(entry, heat.level))),
      ]),
      el("div", { class: "sheet-dock" }, [
        el("button", { class: "btn", type: "button", text: TACO_COPY.done, onclick: closeSheet }),
      ]),
    ]),
  ]);
}
