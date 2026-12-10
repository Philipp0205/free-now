/** Native-feel glue over the app kit: large titles, pull to refresh and screen transitions. All do nothing when the kit is missing. */

import { state } from "./state.js";
import { sheetIsOpen } from "./sheets.js";
import { refresh } from "./session.js";
import { checkForUpdate, holdUpdateReload } from "./app-update.js";
import { recheckWhatsNewOnPull } from "./whats-new-ui.js";

let titleBinding = null;

/**
 * Run a screen change (usually render()) as a push or a pop. With view transitions the old screen slides
 * out and the new one in; without them, or with reduced motion, update() simply runs, in this call.
 * Change `state` before calling and put only the DOM swap in `update`: with a transition it runs a frame later.
 */
export function navigate(update, direction = "push") {
  const transition = window.AppKit?.transition;
  if (!transition || typeof transition.go !== "function") {
    update();
    return Promise.resolve();
  }
  return Promise.resolve(transition.go(update, { direction })).catch((error) => {
    console.error("screen transition failed", error);
  });
}

/**
 * Point the kit's large title at the page that was just drawn. The new bar starts out collapsed or not by where
 * the title sits now, so a redraw while scrolled (the 3s refresh) does not flash the bar before the observer reports.
 */
export function bindLargeTitle() {
  titleBinding?.destroy();
  titleBinding = null;
  const title = document.querySelector(".ak-large-title");
  const navbar = document.querySelector(".ak-navbar");
  if (!title || !navbar) return;
  navbar.classList.toggle("ak-collapsed", title.getBoundingClientRect().bottom <= navbar.offsetHeight + 1);
  titleBinding = window.AppKit?.largeTitle?.(title, { navbar }) ?? null;
}

let pullBinding = null;

/** The pull spinner stays up at least this long (ms), so a fast refresh is not just a flash. The kit holds it (minMs). */
export const PTR_MIN_MS = 700;

/**
 * The refresh the kit runs on a pull. The kit keeps the spinner up for PTR_MIN_MS and hides it once this settles, also
 * when refresh() throws (the rejection is swallowed by the kit). A new build found by the pull reloads only after that
 * minimum, so the reload never cuts the spinner short. Reduced motion keeps the hold, as the kit does.
 */
export async function refreshHeld() {
  const started = Date.now();
  // A pull also looks for a new build. If one takes over meanwhile, its reload waits for the end of the hold.
  const release = holdUpdateReload();
  const found = checkForUpdate({ force: true });
  recheckWhatsNewOnPull();
  try {
    await refresh();
  } finally {
    await found;
    setTimeout(release, Math.max(0, PTR_MIN_MS - (Date.now() - started)));
  }
}

/** A main tab page (Now, Events calendar, Circle, You) is showing with nothing over it. */
function pullIsEligible() {
  if (state.chat || state.past || sheetIsOpen()) return false;
  const page = document.querySelector("[data-page]")?.dataset.page;
  if (!page || page !== state.tab) return false;
  if (page === "map") return state.eventsView !== "map";
  return page === "home" || page === "circle" || page === "you";
}

/**
 * Pull down at the top of a main tab page to run the app's refresh. One binding is kept across redraws (render()
 * runs often, even mid-pull) and dropped only when the page stops being eligible: chat, the map, a sheet, signed out.
 */
export function bindPullToRefresh() {
  if (!pullIsEligible()) {
    pullBinding?.destroy();
    pullBinding = null;
    return;
  }
  if (pullBinding || typeof window.AppKit?.pullToRefresh !== "function") return;
  pullBinding = window.AppKit.pullToRefresh({ onRefresh: refreshHeld, minMs: PTR_MIN_MS });
}
