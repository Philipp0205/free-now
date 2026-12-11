import { state } from "../state.js";
import { el, isLiveSocial } from "../lib.js";
import { BUBBLE_KEY, autoBubbleLine, canShowToday, moodLine, petLineAllowed, readShown } from "./taco-bubble.js";
import { currentReason } from "./mascot.js";

const SHOW_AFTER_MS = 1500;
const HIDE_AFTER_MS = 6000;
let armed = false;
let line = "";
let hideTimer = 0;
let lastPetAt = null;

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
  const data = {
    loaded: !state.booting && !!state.me, meId: state.me?.user?.id, socials: state.socials, plans: state.plans, taco: state.me?.taco, reason: currentReason(),
  };
  const next = canShowToday(shown) ? autoBubbleLine(data, isLiveSocial, Math.random()) : null;
  if (!next) return;
  saveShown(shown);
  place(next);
}

/** Show a line in the one bubble, replacing any bubble on screen, and hide it after a while. */
function place(text) {
  hide();
  line = text;
  document.querySelector(".now-row")?.append(tacoBubble());
  hideTimer = setTimeout(hide, HIDE_AFTER_MS);
}

/** After a pet: show the mood line, whatever today's count, at most once every 20 seconds. */
export function petBubble(now = Date.now()) {
  const text = moodLine(currentReason(now));
  if (!text || !petLineAllowed(lastPetAt, now)) return;
  lastPetAt = now;
  place(text);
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
