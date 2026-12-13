import { state } from "../state.js";
import { tacoShell } from "./taco-shell.js";
import { stageFor, tacoLevel } from "./taco-joy.js";
import { flames, joyFace, joyVars, particles } from "./taco-joy-art.js";
import { isBirthdayUser, outfitsFor } from "./taco-outfit.js";
import { outfitLayer } from "./taco-outfit-art.js";
import { petMood, tummyOf } from "./taco-pet.js";

/** The taco button: it shows the stage of the circle being viewed (face, colour, glow, bounce, effects) and the outfits of the date. */
export function flairTaco(btn, now = new Date()) {
  const level = tacoLevel(state.me?.circle?.heat);
  const outfits = outfitsFor(now, isBirthdayUser(state.me?.user));
  tacoShell(btn);
  const body = btn.querySelector(".t-body");
  body.insertAdjacentHTML("afterbegin", flames(level));
  body.insertAdjacentHTML("beforeend", outfitLayer(outfits));
  if (level > 0) btn.querySelector(".t-face").insertAdjacentHTML("beforeend", joyFace(stageFor(level).expression));
  btn.querySelector(".t-fx").insertAdjacentHTML("beforeend", particles(level));
  btn.dataset.heat = String(level);
  btn.style.cssText += joyVars(level);
  const mood = petMood(tummyOf(state.me?.circle?.heat));
  if (mood) btn.dataset.petMood = mood;
  btn.dataset.tacoOutfit = outfits.join(" ");
  return btn;
}
