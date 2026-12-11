import { applyMood } from "./mascot.js";
import { pulse, resumeFx } from "./mascot-fx.js";
import { wireEyes } from "./mascot-eyes.js";
import { wirePet } from "./mascot-pet.js";

const WOBBLE_MS = 450;

/** Bring the taco button to life: mood face, wobble on tap, eyes, blink and pet. The tap still goes to the button's own handler. */
export function mascotAlive(btn) {
  applyMood(btn);
  resumeFx(btn);
  btn.addEventListener("click", () => pulse("wobble", WOBBLE_MS));
  wirePet(btn);
  wireEyes(btn);
  return btn;
}
