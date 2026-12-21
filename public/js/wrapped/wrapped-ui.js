import { state } from "../state.js";
import { api } from "../session.js";
import { render } from "../render.js";
import { el, skeletonList } from "../lib.js";
import { WRAPPED_COPY as COPY, AWARD_LABELS, awardLine, buddyLine, cardText, sinceNote, summaryRows } from "./wrapped-copy.js";
import { WRAPPED_YEAR, cardsFor, dismissWrapped, isQuiet, isWrappedDismissed, wrappedYear } from "./wrapped-logic.js";

/** A swipe is at least this many px sideways, and more sideways than up or down. */
const SWIPE_MIN = 50;
/** A tap this soon after a swipe is the swipe's own click and is ignored (ms, event time). */
const SWIPE_CLICK_MS = 400;
let lastSwipeAt = -Infinity;

/** Starts the story for a year and loads its numbers. */
export function openWrapped(year = WRAPPED_YEAR) {
  state.sheet = null;
  state.wrapped = { year, status: "loading", data: null, index: 0, enter: true, focus: true };
  render();
  void loadWrapped();
}

/** Opens a direct link after the signed-in shell is ready. */
export function openWrappedFromUrl() {
  if (!/^\/wrapped\/2026\/?$/.test(location.pathname) || !state.me?.circle || state.me.user.email === null) return;
  history.replaceState(history.state, "", "/");
  openWrapped(WRAPPED_YEAR);
}

async function loadWrapped() {
  const story = state.wrapped;
  story.status = "loading";
  try {
    story.data = await api(`/api/me/wrapped?year=${story.year}`);
    story.status = "ready";
  } catch {
    story.status = "error";
  }
  if (state.wrapped === story) render();
}

export function closeWrapped() {
  state.wrapped = null;
  render();
}

function retryWrapped() {
  state.wrapped.focus = true;
  render();
  void loadWrapped();
}

/** Moves to another card: -1 back, +1 next. Stays put at either end. */
function step(direction) {
  const story = state.wrapped;
  if (story?.status !== "ready") return;
  const next = story.index + direction;
  if (next < 0 || next >= cardsFor(story.data).length) return;
  story.index = next;
  story.enter = true;
  render();
}

function onTap(direction, event) {
  if (event.timeStamp - lastSwipeAt < SWIPE_CLICK_MS) return;
  step(direction);
}

/** Left and right arrows walk the cards. Escape is handled with the other overlays in nav.js. */
document.addEventListener("keydown", (event) => {
  if (!state.wrapped) return;
  if (event.key === "ArrowRight") step(1);
  else if (event.key === "ArrowLeft") step(-1);
  else return;
  event.preventDefault();
});

/** A horizontal swipe on the stage: left goes forward, right goes back. */
function bindSwipe(stage) {
  let start = null;
  stage.addEventListener("pointerdown", (event) => { start = { x: event.clientX, y: event.clientY }; });
  stage.addEventListener("pointerup", (event) => {
    if (!start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    start = null;
    if (Math.abs(dx) < SWIPE_MIN || Math.abs(dx) < Math.abs(dy)) return;
    lastSwipeAt = event.timeStamp;
    step(dx < 0 ? 1 : -1);
  });
  stage.addEventListener("pointercancel", () => { start = null; });
}

function progressBar(at, total) {
  const segments = Array.from({ length: total }, (_, index) => el("span", { class: index < at ? "seg on" : "seg" }));
  return el("div", {
    class: "wrapped-progress",
    role: "progressbar",
    "aria-label": COPY.progress(at, total),
    "aria-valuemin": "1",
    "aria-valuemax": String(total),
    "aria-valuenow": String(at),
  }, segments);
}

function cardBody(card, year) {
  if (card.id === "summary") return summaryBody(card.data);
  const text = cardText(card, year);
  return [
    el("p", { class: text.kicker === COPY.taco ? "wrapped-kicker taco" : "wrapped-kicker", text: text.kicker }),
    text.big ? el("p", { class: card.id === "intro" ? "wrapped-big title" : "wrapped-big", text: text.big }) : null,
    card.id === "buddies" ? buddyList(card.buddies) : null,
    card.id === "awards" ? awardList(card.circles) : null,
    el("p", { class: "wrapped-line", text: text.line }),
  ];
}

/** One block per circle: its name, then the top host and top joiner lines. The viewer's own line is highlighted. */
function awardList(circles) {
  const line = (label, winner) => (
    winner ? el("p", { class: winner.isMe ? "me" : "", text: awardLine(label, winner) }) : null
  );
  return el("ul", { class: "wrapped-awards" }, circles.map((circle) => el("li", {}, [
    el("h3", { text: circle.circleName }),
    line(AWARD_LABELS.host, circle.topHost),
    line(AWARD_LABELS.joiner, circle.topJoiner),
  ])));
}

function buddyList(buddies) {
  return el("ol", { class: "wrapped-buddies" }, buddies.map((buddy) => el("li", { text: buddyLine(buddy) })));
}

function summaryBody(data) {
  const rows = summaryRows(data).map(([label, value]) => (
    el("li", {}, [el("span", { text: label }), el("strong", { text: String(value) })])
  ));
  return [
    el("p", { class: "wrapped-kicker taco", text: COPY.taco }),
    el("h2", { class: "wrapped-big small", text: COPY.summaryTitle }),
    isQuiet(data) ? el("p", { class: "wrapped-line", text: COPY.quiet }) : null,
    rows.length ? el("ul", { class: "wrapped-summary" }, rows) : null,
    el("p", { class: "wrapped-note", text: sinceNote(data.eventsSince, data.year) }),
  ];
}

/** The card on screen, or the loading and error states. */
function stageContent(story) {
  if (story.status === "loading") return [skeletonList(3, "wrapped-skel")];
  if (story.status === "error") {
    return [
      el("p", { class: "wrapped-line", role: "alert", text: COPY.error }),
      el("button", { class: "btn secondary", type: "button", text: COPY.retry, onclick: retryWrapped }),
    ];
  }
  return cardBody(cardsFor(story.data)[story.index], story.year);
}

/** The two tap zones over the card: the left third goes back, the right two thirds go on. */
function tapZones() {
  return [
    el("button", { class: "wrapped-zone back", type: "button", "aria-label": COPY.back, onclick: (event) => onTap(-1, event) }),
    el("button", { class: "wrapped-zone next", type: "button", "aria-label": COPY.next, onclick: (event) => onTap(1, event) }),
  ];
}

/** The full-screen story. Mounted by shell() while state.wrapped is set. */
export function wrappedScreen() {
  const story = state.wrapped;
  const ready = story.status === "ready";
  const total = ready ? cardsFor(story.data).length : 1;
  const card = el("div", { class: story.enter ? "wrapped-card enter" : "wrapped-card" }, stageContent(story));
  story.enter = false;
  const stage = el("div", { class: "wrapped-stage" }, [card, ...(ready ? tapZones() : [])]);
  bindSwipe(stage);
  const view = el("section", {
    id: "wrapped-view",
    class: "wrapped",
    role: "dialog",
    "aria-modal": "true",
    "aria-label": COPY.dialogLabel(story.year),
    tabindex: "-1",
  }, [
    el("header", { class: "wrapped-top" }, [
      progressBar(ready ? story.index + 1 : 1, total),
      el("button", { class: "wrapped-close", type: "button", text: COPY.close, "aria-label": COPY.closeLabel, onclick: closeWrapped }),
    ]),
    stage,
  ]);
  if (story.focus) {
    story.focus = false;
    queueMicrotask(() => document.getElementById("wrapped-view")?.focus({ preventScroll: true }));
  }
  return view;
}

function dismissCard() {
  dismissWrapped(wrappedYear(Date.now()));
  render();
}

/** The card at the top of Now in December and January. Null outside that window or once dismissed. */
export function wrappedHomeCard() {
  const year = wrappedYear(Date.now());
  if (!year || isWrappedDismissed(year)) return null;
  return el("section", { class: "wrapped-entry", "aria-label": COPY.entryTitle(year) }, [
    el("div", { class: "copy" }, [
      el("strong", { text: `${COPY.taco} ${COPY.entryTitle(year)}` }),
      el("span", { text: COPY.entryLine }),
    ]),
    el("div", { class: "actions" }, [
      el("button", { class: "btn", type: "button", text: COPY.open, "aria-label": COPY.openLabel, onclick: () => openWrapped(year) }),
      el("button", { class: "wrapped-x", type: "button", text: COPY.dismiss, "aria-label": COPY.dismissLabel, onclick: dismissCard }),
    ]),
  ]);
}
