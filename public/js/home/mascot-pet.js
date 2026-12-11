// Long-press to pet the mascot: hold 500 ms without moving more than 10 px. The click that follows is swallowed.
import { pulse } from "./mascot-fx.js";
import { petBubble } from "./taco-bubble-ui.js";

const HOLD_MS = 500;
const SLOP_PX = 10;
const PET_MS = 1600;
let swallow = false;

/** Wire the hold on one button: pet it, vibrate where supported, and keep the free sheet from opening. */
export function wirePet(btn) {
  let timer = 0;
  let from = null;
  const stop = () => { clearTimeout(timer); timer = 0; };
  btn.addEventListener("pointerdown", (event) => {
    from = { x: event.clientX, y: event.clientY };
    timer = setTimeout(() => {
      swallow = true;
      pulse("pet", PET_MS);
      petBubble();
      navigator.vibrate?.(30);
    }, HOLD_MS);
  });
  btn.addEventListener("pointermove", (event) => {
    if (timer && Math.hypot(event.clientX - from.x, event.clientY - from.y) > SLOP_PX) stop();
  });
  for (const type of ["pointerup", "pointercancel"]) {
    btn.addEventListener(type, () => { stop(); if (swallow) setTimeout(() => { swallow = false; }, 400); });
  }
  btn.addEventListener("click", (event) => {
    if (!swallow) return;
    swallow = false;
    event.stopImmediatePropagation();
    event.preventDefault();
  }, true);
  btn.addEventListener("contextmenu", (event) => event.preventDefault());
}
