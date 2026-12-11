import { el } from "../lib.js";
import { state } from "../state.js";
import { closeSheet } from "../sheets.js";
import { TACO_COPY } from "./taco-copy.js";
import { stillTaco } from "../home/taco-form-static.js";

/** The still evolution form of a level at 56 px: its fillings, labelled like the plain taco art. */
function formArt(entry) {
  const holder = el("span");
  holder.innerHTML = stillTaco(entry.level, 56);
  const svg = holder.firstElementChild;
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", TACO_COPY.artLabel(entry.level, entry.name));
  return svg;
}

/** One row of the level list: the taco form at that level, its name and the points it needs. */
function levelRow(entry, current) {
  const here = entry.level === current;
  return el("li", { class: `taco-level-row${here ? " current" : ""}`, "aria-current": here ? "true" : null }, [
    formArt(entry),
    el("div", { class: "taco-level-text" }, [
      el("span", { class: "taco-level-name", text: entry.name }),
      el("span", { class: "help", text: TACO_COPY.levelAt(entry.at) }),
    ]),
    here ? el("span", { class: "taco-badge", text: TACO_COPY.currentTag }) : null,
  ]);
}

/** A short heading with its lines of explanation. */
function ruleBlock(heading, lines) {
  return el("section", { class: "taco-rule" }, [
    el("h3", { text: heading }),
    ...lines.map((line) => el("p", { class: "help", text: line })),
  ]);
}

/** The sheet opened from the taco card: every level, your points, how points are earned and lost. */
export function tacoSheet() {
  const taco = state.me?.taco;
  const rules = taco?.rules;
  if (!taco || !rules) return el("div");
  const next = taco.next ? TACO_COPY.toNext(taco.pointsToNext, taco.next.name) : TACO_COPY.maxedLine;
  const lose = [TACO_COPY.loseLine(rules.windowDays)];
  if (taco.expiringSoon > 0) lose.push(TACO_COPY.expiring(taco.expiringSoon));
  return el("div", {}, [
    el("button", { class: "scrim", type: "button", "aria-label": "Close", onclick: closeSheet }),
    el("div", { class: "sheet taco-sheet", role: "dialog", "aria-label": TACO_COPY.sheetTitle }, [
      el("div", { class: "sheet-head" }, [
        el("div", { class: "grabber" }),
        el("h2", { text: TACO_COPY.sheetTitle }),
        el("p", { class: "help", text: TACO_COPY.sheetIntro(rules.windowDays) }),
      ]),
      el("div", { class: "sheet-scroll" }, [
        el("p", { class: "taco-mine", text: `${TACO_COPY.points(taco.points)}. ${next}` }),
        el("h3", { text: TACO_COPY.levelsHeading }),
        el("ul", { class: "taco-levels" }, rules.levels.map((entry) => levelRow(entry, taco.level))),
        ruleBlock(TACO_COPY.earnHeading, [
          TACO_COPY.earnJoin(rules.join),
          TACO_COPY.earnHost(rules.host, rules.hostBonusPerGuest, rules.hostBonusCap),
        ]),
        ruleBlock(TACO_COPY.loseHeading, lose),
      ]),
      el("div", { class: "sheet-dock" }, [
        el("button", { class: "btn", type: "button", text: TACO_COPY.done, onclick: closeSheet }),
      ]),
    ]),
  ]);
}
