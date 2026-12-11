import { state } from "../state.js";
import { tacoShell } from "./taco-shell.js";
import { gearMarkup, tacoLevel } from "./taco-gear.js";
import { heatAura } from "./taco-heat-art.js";
import { isBirthdayUser, outfitsFor } from "./taco-outfit.js";
import { outfitLayer } from "./taco-outfit-art.js";
import { petMood, tummyOf } from "./taco-pet.js";

/** The sleepy taco button: it shows the heat of the circle being viewed (gear, colour, flames) and the outfits of the date. */
export function flairTaco(btn, now = new Date()) {
  const level = tacoLevel(state.me?.circle?.heat);
  const outfits = outfitsFor(now, isBirthdayUser(state.me?.user));
  tacoShell(btn);
  const body = btn.querySelector(".t-body");
  body.insertAdjacentHTML("afterbegin", heatAura(level));
  body.insertAdjacentHTML("beforeend", gearMarkup(level, "on") + outfitLayer(outfits));
  btn.querySelector(".t-fx").insertAdjacentHTML("beforeend", gearMarkup(level, "beside"));
  btn.dataset.heat = String(level);
  const mood = petMood(tummyOf(state.me?.circle?.heat));
  if (mood) btn.dataset.petMood = mood;
  btn.dataset.tacoOutfit = outfits.join(" ");
  return btn;
}
