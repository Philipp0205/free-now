// Eyes that follow a finger while it is down, and a blink every few seconds. No constant loop:
// one rAF per move batch while a pointer is down, and one setTimeout chain that stops when it cannot be seen.
import { applyMood } from "./mascot.js";
import { nowButton, reducedMotion } from "./mascot-fx.js";

const MAX_UNITS = 3;
const FACE_TILT = (28 * Math.PI) / 180;
let down = false;
let point = null;
let frame = 0;
let eye = { x: 0, y: 0 };
let blinkTimer = 0;
let wired = false;

const faceNode = () => document.querySelector(".orb.taco-shell .t-face");

function paintEye(face) {
  face?.style.setProperty("--eye-x", String(eye.x));
  face?.style.setProperty("--eye-y", String(eye.y));
}

function setEye(x, y) {
  eye = { x, y };
  paintEye(faceNode());
}

/** Aim the eyes at the pointer: up to 3 svg units, turned into the face's own tilted axes. */
function aim() {
  frame = 0;
  const face = faceNode();
  if (!down || !point || !face) return;
  const box = face.getBoundingClientRect();
  const dx = point.x - (box.left + box.width / 2);
  const dy = point.y - (box.top + box.height / 2);
  const len = Math.hypot(dx, dy) || 1;
  const k = Math.min(MAX_UNITS, len / 15) / len;
  const [cos, sin] = [Math.cos(FACE_TILT), Math.sin(FACE_TILT)];
  setEye((dx * cos - dy * sin) * k, (dx * sin + dy * cos) * k);
}

function onDown(event) {
  if (reducedMotion() || !faceNode()) return;
  down = true;
  point = { x: event.clientX, y: event.clientY };
  frame = requestAnimationFrame(aim);
}

function onMove(event) {
  if (!down) return;
  point = { x: event.clientX, y: event.clientY };
  if (!frame) frame = requestAnimationFrame(aim);
}

function onUp() {
  if (!down) return;
  down = false;
  if (frame) cancelAnimationFrame(frame);
  frame = 0;
  setEye(0, 0);
}

const sees = (name) => !/mood-(sleepy|sad)|fx-pet/.test(name);

function scheduleBlink() {
  blinkTimer = setTimeout(blink, 3000 + Math.random() * 4000);
}

/** One blink, then the next: stops (until the next render) when the tab is hidden or the button is gone. */
function blink() {
  blinkTimer = 0;
  const btn = nowButton();
  if (!btn || document.hidden || reducedMotion()) return;
  applyMood(btn);
  if (sees(btn.className)) {
    btn.classList.add("blink");
    setTimeout(() => btn.classList.remove("blink"), 150);
  }
  scheduleBlink();
}

/** Give a fresh (not yet attached) button its eye position back and make sure the blink chain runs. */
export function wireEyes(btn) {
  if (!wired) {
    wired = true;
    document.addEventListener("pointerdown", onDown, { passive: true });
    document.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerup", onUp, { passive: true });
    document.addEventListener("pointercancel", onUp, { passive: true });
    document.addEventListener("visibilitychange", () => { if (!document.hidden) wireEyes(); });
  }
  paintEye(btn?.querySelector(".t-face"));
  if (!blinkTimer && !document.hidden && !reducedMotion()) scheduleBlink();
}
