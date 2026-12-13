import { state } from "../state.js";
import { tacoShell } from "./taco-shell.js";
import { stageFor, tacoLevel } from "./taco-joy.js";
import { flames, joyFace, joyVars, objectFace, particles } from "./taco-joy-art.js";
import { isBirthdayUser, outfitsFor } from "./taco-outfit.js";
import { outfitLayer } from "./taco-outfit-art.js";
import { petMood, tummyOf } from "./taco-pet.js";
import { isDrawn, mascotOfCircle, objectArt } from "./mascots.js";

/** The mascot button: the circle's mascot at the stage of the circle being viewed (colour, glow, bounce, effects). The taco also gets its face and the outfits of the date. */
export function flairTaco(btn, now = new Date()) {
  const level = tacoLevel(state.me?.circle?.heat);
  const mascot = mascotOfCircle(state.me?.circle);
  const drawn = isDrawn(mascot);
  const outfits = drawn ? outfitsFor(now, isBirthdayUser(state.me?.user)) : [];
  const art = drawn ? "" : objectArt(mascot) + (level > 0 ? objectFace(mascot, stageFor(level).expression) : "");
  tacoShell(btn, art);
  const body = btn.querySelector(".t-body");
  body.insertAdjacentHTML("afterbegin", flames(level));
  body.insertAdjacentHTML("beforeend", outfitLayer(outfits));
  if (drawn && level > 0) btn.querySelector(".t-face").insertAdjacentHTML("beforeend", joyFace(stageFor(level).expression));
  btn.querySelector(".t-fx").insertAdjacentHTML("beforeend", particles(level));
  btn.dataset.heat = String(level);
  btn.dataset.mascot = mascot.id;
  btn.style.cssText += joyVars(level, mascot);
  const mood = petMood(tummyOf(state.me?.circle?.heat));
  if (mood) btn.dataset.petMood = mood;
  btn.dataset.tacoOutfit = outfits.join(" ");
  return btn;
}
