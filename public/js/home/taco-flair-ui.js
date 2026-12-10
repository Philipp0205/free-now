import { state } from "../state.js";
import { tacoShell } from "./taco-shell.js";
import { FORMS, FORM_KEY, formIndexForLevel, parseStoredForm, shouldEvolve, tacoLevel } from "./taco-form.js";
import { evolveBurst, formDeco, formOpen } from "./taco-form-art.js";
import { isBirthdayUser, outfitsFor } from "./taco-outfit.js";
import { outfitLayer } from "./taco-outfit-art.js";

const EVOLVE_MS = 1400;
let evolvingUntil = 0;

function readSeen() {
  try {
    return parseStoredForm(localStorage.getItem(FORM_KEY));
  } catch {
    return -1;
  }
}

function saveSeen(index) {
  try {
    localStorage.setItem(FORM_KEY, String(index));
  } catch {
    // Private mode: the flash may replay on the next open.
  }
}

/** True while the evolution flash should show; starts it when the stored form is lower than the current one. */
function evolving(index) {
  const stored = readSeen();
  if (stored !== index) saveSeen(index);
  if (shouldEvolve(stored, index)) evolvingUntil = Date.now() + EVOLVE_MS;
  return Date.now() < evolvingUntil;
}

/** The sleepy taco button, grown into its form and dressed for the date. */
export function flairTaco(btn) {
  addTacoFlair(tacoShell(btn));
  return btn;
}

/** Wrap .t-body in its form layer, add the decorations and outfit inside it, and tag the button. */
function addTacoFlair(btn, now = new Date()) {
  const level = tacoLevel(state.me?.taco);
  const index = formIndexForLevel(level);
  const form = FORMS[index];
  const outfits = outfitsFor(now, isBirthdayUser(state.me?.user));
  btn.dataset.tacoLevel = String(level);
  btn.dataset.tacoForm = form;
  btn.dataset.tacoOutfit = outfits.join(" ");
  const body = btn.querySelector(".t-body");
  body.insertAdjacentHTML("beforebegin", `${formOpen(form)}</g>`);
  const wrap = body.previousElementSibling;
  wrap.append(body);
  body.insertAdjacentHTML("beforeend", formDeco(form) + outfitLayer(outfits));
  if (!evolving(index)) return;
  btn.classList.add("t-evolving");
  btn.querySelector(".t-art").insertAdjacentHTML("beforeend", evolveBurst());
  setTimeout(() => btn.classList.remove("t-evolving"), Math.max(0, evolvingUntil - Date.now()));
}
