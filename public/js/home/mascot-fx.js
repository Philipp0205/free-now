// Short effect classes (fx-wobble, fx-pet, fx-dance) on the Now button. The button is rebuilt on every
// render, so the end times live here and a fresh button picks the running ones up again.
const until = {};

export const nowButton = () => document.querySelector(".orb.taco-shell");
export const reducedMotion = () => Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches);

/** Run an effect for `ms` on the button on screen. Reduced motion runs none. */
export function pulse(name, ms) {
  if (reducedMotion()) return;
  until[name] = Date.now() + ms;
  nowButton()?.classList.add(`fx-${name}`);
  setTimeout(() => { if (Date.now() >= until[name]) nowButton()?.classList.remove(`fx-${name}`); }, ms + 20);
}

/** Put the effects still running on a freshly built button. */
export function resumeFx(btn) {
  for (const [name, end] of Object.entries(until)) if (end > Date.now()) btn.classList.add(`fx-${name}`);
}
