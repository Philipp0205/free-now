import { state } from "../state.js";
import { api } from "../session.js";
import { render } from "../render.js";
import { el } from "../lib.js";
import { HOME_FILTERS, writeHomeFilter } from "./home-filter.js";
import { HOME_FILTER_COPY } from "./home-filter-copy.js";

let pastLoads = 0;

/** Loads the ended events from the same endpoint as the Past events screen. Shows the skeleton until it lands. */
async function loadHomePast(load) {
  const circleId = state.circleId;
  state.homePast = { status: "loading", days: null };
  try {
    const days = (await api("/api/past")).days;
    if (load !== pastLoads || circleId !== state.circleId) return;
    state.homePast = { status: "ready", days };
  } catch {
    if (load !== pastLoads || circleId !== state.circleId) return;
    state.homePast = { status: "failed", days: null };
  }
  render();
}

/** Starts the Past load once when that chip is showing and nothing was asked yet (for example after a reload or a circle switch). */
export function ensureHomePast() {
  if (state.homeFilter !== "past" || state.homePast.status !== "idle") return;
  const load = ++pastLoads;
  state.homePast = { status: "loading", days: null };
  // After this render, so a render never starts another render.
  queueMicrotask(() => { void loadHomePast(load); });
}

/** Picks a chip, remembers it, and redraws. Past is fetched fresh each time it is chosen. */
export function setHomeFilter(filter) {
  state.homeFilter = filter;
  writeHomeFilter(filter);
  state.cardMenu = null;
  pastLoads += 1;
  state.homePast = { status: "idle", days: null };
  ensureHomePast();
  render();
}

/** The row of filter chips for the Now list. */
export function homeFilterChips() {
  return el("div", { class: "home-chips", role: "group", "aria-label": HOME_FILTER_COPY.label }, HOME_FILTERS.map((id) => (
    el("button", {
      class: state.homeFilter === id ? "home-chip on" : "home-chip",
      type: "button",
      "data-filter": id,
      "aria-pressed": state.homeFilter === id ? "true" : "false",
      text: HOME_FILTER_COPY.chips[id],
      onclick: () => setHomeFilter(id),
    })
  )));
}
