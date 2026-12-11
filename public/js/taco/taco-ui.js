import { state } from "../state.js";
import { el, scheduleErrorClear } from "../lib.js";
import { TACO_COPY } from "./taco-copy.js";
import { openSheet } from "../sheets.js";
import { tacoArt } from "./taco-art.js";
import { circleTacoSection } from "./taco-circle-ui.js";
import { levelUpMessage, readSeenLevel, shouldCelebrate, writeSeenLevel } from "./taco-logic.js";

function nextLine(taco) {
  return taco.next ? TACO_COPY.toNext(taco.pointsToNext, taco.next.name) : TACO_COPY.maxedLine;
}

/** The taco card: art, level name, points, a progress bar and the line to the next level. */
export function tacoCard(me) {
  const taco = me?.taco;
  if (!taco) return null;
  const percent = Math.round(taco.progress * 100);
  return el("section", { class: "panel taco-card" }, [
    el("h3", { text: TACO_COPY.title }),
    tacoArt(taco),
    el("button", {
      class: "taco-level taco-level-btn",
      type: "button",
      "aria-label": TACO_COPY.howButton,
      onclick: () => openSheet("taco"),
    }, [taco.name]),
    el("p", { class: "help taco-points", text: TACO_COPY.points(taco.points) }),
    el("div", {
      class: "taco-bar",
      role: "progressbar",
      "aria-label": TACO_COPY.progressLabel,
      "aria-valuemin": 0,
      "aria-valuemax": 100,
      "aria-valuenow": percent,
    }, [el("span", { style: `width:${percent}%` })]),
    el("p", { class: "help taco-next", text: nextLine(taco) }),
    circleTacoSection(me),
  ]);
}

/** After /api/me lands: toast once when the level went up, and remember the level. The first load stays silent. */
export function noteTacoLevel(me) {
  const taco = me?.taco;
  if (!taco) return;
  const seen = readSeenLevel(localStorage);
  if (seen === taco.level) return;
  writeSeenLevel(localStorage, taco.level);
  if (!shouldCelebrate(seen, taco.level)) return;
  state.error = levelUpMessage(taco);
  scheduleErrorClear();
}
