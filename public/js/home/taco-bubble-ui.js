import { state } from "../state.js";
import { el, isLiveSocial } from "../lib.js";
import { api } from "../session.js";
import { BUBBLE_COPY } from "./taco-bubble-copy.js";
import { ROTATE_MS, moodLine, nextLine, petLineAllowed, petTeachLine, rotationLines, taughtLineFor } from "./taco-bubble.js";
import { currentReason } from "./mascot.js";
import { pulse } from "./mascot-fx.js";
import { fedLine } from "./taco-heat-lines.js";
import { notePetSeen } from "./taco-pet-ui.js";

const SHOW_AFTER_MS = 1500;
/** Lines longer than this get the smaller "long" type, so three lines still fit above the hint on a 320px phone. */
const LONG_LINE = 36;
const bubbleClass = (text) => (text.length > LONG_LINE ? "taco-bubble long" : "taco-bubble");

let line = "";
let announce = false;
let timer = 0;
let lastPetAt = null;
let checkQueued = false;
let levelChanged = false;
let reaction = "";

/** The data the lines come from, read fresh from app state. */
function data() {
  return {
    loaded: !state.booting && !!state.me, meId: state.me?.user?.id, socials: state.socials, plans: state.plans, taco: state.me?.taco, heat: state.me?.circle?.heat, now: Date.now(), levelChanged, reason: currentReason(), spontiLines: state.me?.spontiLines,
  };
}

const canRotate = () => state.tab === "home" && !document.hidden && !!document.querySelector(".now-row");

function stop() {
  clearTimeout(timer);
  timer = 0;
}

/** (Re)start the one rotation timer, so a line always gets its full time. */
function schedule() {
  stop();
  timer = setTimeout(tick, ROTATE_MS);
}

/** Rotate on the timer, and stop for good when Now is not on screen. Returning re-arms it. */
function tick() {
  timer = 0;
  if (!canRotate()) return;
  advance(false);
}

/** Put `text` in the bubble: in place when it is on screen (so a screen reader sees a change), else on the Now row. */
function show(text, polite) {
  reaction = "";
  line = text;
  announce = polite;
  const node = document.querySelector(".taco-bubble");
  if (node) paint(node);
  else document.querySelector(".now-row")?.append(tacoBubble());
  if (!document.hidden) schedule();
}

/** Update the text and live mode of the bubble, and replay its pop. */
function paint(node) {
  node.setAttribute("aria-live", announce ? "polite" : "off");
  node.textContent = line;
  node.classList.toggle("long", line.length > LONG_LINE);
  node.classList.remove("pop");
  void node.offsetWidth;
  node.classList.add("pop");
}

/** Move to the next line of the cycle. `byUser` (a tap) lets screen readers announce it. */
function advance(byUser) {
  const next = nextLine(rotationLines(data(), isLiveSocial), line);
  if (next) show(next, byUser);
  else schedule();
}

/** After a pet: show what the taco needs or an explainer, else the mood line, right away, at most once every 20 seconds. */
export function petBubble(now = Date.now()) {
  const text = petTeachLine(state.me?.circle?.heat, Math.random()) ?? moodLine(currentReason(now));
  if (!text || !petLineAllowed(lastPetAt, now)) return;
  lastPetAt = now;
  show(text, true);
}

/**
 * Once per app open, after the first paint: notes what the circle was fed since last time. A fresh feeding gets its
 * reaction (one happy bounce, none with reduced motion, and a line) and a fresh level change puts the explainers first.
 */
function checkSeen() {
  if (state.tab !== "home") {
    checkQueued = false;
    return;
  }
  const heat = state.me?.circle?.heat;
  if (state.booting || !state.me || !heat) return;
  const seen = notePetSeen(heat);
  levelChanged = Boolean(seen.levelChanged);
  const text = seen.fed ? fedLine(seen.fed, heat) : null;
  if (!text) return;
  pulse("dance", 1200);
  show(text, true);
  reaction = text;
}

/** Called on every home render: starts the rotation when it is not already running (never a second timer), and the one-off feeding check. */
export function armTacoBubble() {
  if (!checkQueued) {
    checkQueued = true;
    setTimeout(checkSeen, SHOW_AFTER_MS);
  }
  if (!timer && state.tab === "home" && !document.hidden) schedule();
}

/** The bubble element, always while Now has a line (the mood line first), else null. A tap skips to the next line, or offers Remove on a line you taught. */
export function tacoBubble() {
  const lines = rotationLines(data(), isLiveSocial);
  if (!(reaction && line === reaction) && !lines.includes(line)) line = lines[0] ?? "";
  if (!line) return null;
  return el("div", { class: bubbleClass(line), role: "status", "aria-live": announce ? "polite" : "off", text: line, onclick: tapBubble });
}

/** A first tap on a line you taught adds a Remove action (and a fresh full interval to use it); any other tap skips to the next line. */
function tapBubble(event) {
  const mine = taughtLineFor(state.me?.spontiLines, line);
  const bubble = event.currentTarget;
  if (!mine?.mine || bubble.querySelector(".taco-bubble-remove")) return advance(true);
  bubble.append(el("button", { class: "taco-bubble-remove", type: "button", text: BUBBLE_COPY.removeLine, onclick: (e) => removeTaught(e, mine) }));
  if (!document.hidden) schedule();
}

async function removeTaught(event, taught) {
  event.stopPropagation();
  try {
    await api(`/api/sponti/${encodeURIComponent(taught.id)}`, { method: "DELETE" });
    state.me.spontiLines = state.me.spontiLines.filter((l) => l.id !== taught.id);
  } catch {
    // Already gone or offline: the bubble just moves on.
  }
  const next = nextLine(rotationLines(data(), isLiveSocial), line);
  if (next) return show(next, true);
  line = "";
  document.querySelector(".taco-bubble")?.remove();
}

// Pause while the page is hidden, resume (with a fresh full interval) when it is visible on Now again.
document.addEventListener("visibilitychange", () => {
  if (document.hidden) stop();
  else if (canRotate()) schedule();
});
