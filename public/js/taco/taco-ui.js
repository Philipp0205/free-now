import { el } from "../lib.js";
import { TACO_COPY } from "./taco-copy.js";
import { openSheet } from "../sheets.js";
import { circleTacoSection } from "./taco-circle-ui.js";
import { stillTaco } from "../home/taco-gear-still.js";

/** The still taco with a heat level's gear, labelled with the level name. */
export function stageArt(entry, size) {
  const holder = el("span");
  holder.innerHTML = stillTaco(entry.level, size);
  const svg = holder.firstElementChild;
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", TACO_COPY.artLabel(entry.level, entry.name));
  return svg;
}

/** The "Circle taco" panel on the You tab: the circle's taco stage, its name (opens the stages sheet) and how it works. Null without a circle. */
export function circleTacoCard(me) {
  const heat = me?.circle?.heat;
  if (!heat) return null;
  return el("section", { class: "panel taco-card" }, [
    el("h3", { text: TACO_COPY.title }),
    stageArt(heat, 120),
    el("button", {
      class: "taco-level taco-level-btn",
      type: "button",
      "aria-label": TACO_COPY.howButton,
      onclick: () => openSheet("taco"),
    }, [heat.name]),
    circleTacoSection(me),
  ]);
}
