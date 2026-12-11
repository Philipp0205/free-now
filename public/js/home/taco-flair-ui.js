import { state } from "../state.js";
import { tacoShell } from "./taco-shell.js";
import { gearMarkup, tacoLevel } from "./taco-gear.js";
import { isBirthdayUser, outfitsFor } from "./taco-outfit.js";
import { outfitLayer } from "./taco-outfit-art.js";

/** The sleepy taco button wearing its level gear and the outfits of the date (hats and sunglasses on top). */
export function flairTaco(btn, now = new Date()) {
  const level = tacoLevel(state.me?.taco);
  const outfits = outfitsFor(now, isBirthdayUser(state.me?.user));
  tacoShell(btn);
  const body = btn.querySelector(".t-body");
  body.insertAdjacentHTML("beforeend", gearMarkup(level, "on") + outfitLayer(outfits));
  btn.querySelector(".t-fx").insertAdjacentHTML("beforeend", gearMarkup(level, "beside"));
  btn.dataset.tacoLevel = String(level);
  btn.dataset.tacoOutfit = outfits.join(" ");
  return btn;
}
