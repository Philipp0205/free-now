import { state } from "../state.js";
import { el, isLiveSocial } from "../lib.js";
import { BUBBLE_KEY, canShowToday, pickBubbleLine, readShown } from "./taco-bubble.js";

const SHOW_AFTER_MS = 1500;
const HIDE_AFTER_MS = 6000;
let armed = false;
let line = "";
let hideTimer = 0;

function readSaved(now) {
  try {
    return readShown(localStorage.getItem(BUBBLE_KEY), now);
  } catch {
    return readShown(null, now);
  }
}

function saveShown(shown) {
  try {
    localStorage.setItem(BUBBLE_KEY, JSON.stringify({ day: shown.day, count: shown.count + 1 }));
  } catch {
    // Private mode: the once-per-open flag still limits it.
  }
}

function hide() {
  clearTimeout(hideTimer);
  if (!line) return;
  line = "";
  document.querySelector(".taco-bubble")?.remove();
}

/** Pick a line from what the app already has and show it, if today's cap allows. */
function show() {
  const now = new Date();
  const shown = readSaved(now);
  if (state.tab !== "home") {
    armed = false;
    return;
  }
  const data = { loaded: !state.booting && !!state.me, meId: state.me?.user?.id, socials: state.socials, plans: state.plans, taco: state.me?.taco };
  const next = canShowToday(shown) ? pickBubbleLine(data, isLiveSocial, Math.random()) : null;
  if (!next) return;
  saveShown(shown);
  line = next;
  document.querySelector(".now-row")?.append(tacoBubble());
  hideTimer = setTimeout(hide, HIDE_AFTER_MS);
}

/** Called on every home render: arms the one bubble of this app open. */
export function armTacoBubble() {
  if (armed) return;
  armed = true;
  setTimeout(show, SHOW_AFTER_MS);
}

/** The bubble element while a line is showing, else null. Tap dismisses it. */
export function tacoBubble() {
  if (!line) return null;
  return el("div", { class: "taco-bubble", role: "status", "aria-live": "polite", text: line, onclick: hide });
}
