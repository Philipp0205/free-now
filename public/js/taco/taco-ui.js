import { el } from "../lib.js";
import { TACO_COPY } from "./taco-copy.js";
import { openSheet } from "../sheets.js";
import { circleTacoSection } from "./taco-circle-ui.js";
import { stillTaco } from "../home/taco-gear-still.js";
import { mascotOfCircle } from "../home/mascots.js";
import { state } from "../state.js";

/** The still mascot of the circle (the taco by default) with a heat level's stage, labelled with the level name. */
export function stageArt(entry, size) {
  const mascot = mascotOfCircle(state.me?.circle);
  const holder = el("span");
  holder.innerHTML = stillTaco(entry.level, size, mascot.id);
  const svg = holder.firstElementChild;
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", TACO_COPY.artLabel(entry.level, entry.name, mascot.label));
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
      "aria-label": TACO_COPY.sheetTitle(mascotOfCircle(me?.circle).label),
      onclick: () => openSheet("taco"),
    }, [heat.name]),
    circleTacoSection(me),
  ]);
}
