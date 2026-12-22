import { state } from "../state.js";
import { el } from "../lib.js";
import { BUBBLE_COPY } from "./taco-bubble-copy.js";
import { tacoLevel } from "./taco-joy.js";
import { fedSignature, fedSince, levelChanged, petMood, tummyOf } from "./taco-pet.js";

const PET_KEY = "fn_taco_pet";

/** The compact tummy bar next to the taco, or null without circle heat. */
export function tummyMeter() {
  const tummy = tummyOf(state.me?.circle?.heat);
  if (tummy == null) return null;
  return el("div", { class: "taco-tummy-group" }, [
    el("div", {
      class: "taco-tummy", role: "meter", "aria-label": BUBBLE_COPY.tummyLabel,
      "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(Math.round(tummy)), "data-pet-mood": petMood(tummy),
    }, [el("span", { class: "taco-tummy-fill", style: `width:${Math.round(tummy)}%` })]),
    el("span", { class: "taco-tummy-level", text: BUBBLE_COPY.tacoLevel(tacoLevel(state.me?.circle?.heat)) }),
  ]);
}

function readPet() {
  try {
    return JSON.parse(localStorage.getItem(PET_KEY)) || null;
  } catch {
    return null;
  }
}

/** Compare the heat with what this device saw last, remember it, and say what fed the circle and whether the level changed. */
export function notePetSeen(heat) {
  const saved = readPet();
  const seen = { fed: fedSince(saved?.sig, heat), levelChanged: levelChanged(saved?.level, heat) };
  try {
    localStorage.setItem(PET_KEY, JSON.stringify({ sig: fedSignature(heat), level: heat.level }));
  } catch {
    // Private mode: the next open counts as a first one and stays silent.
  }
  return seen;
}
