import { state } from "./state.js";
import { stickChatLog } from "./chat.js";
import { liftSheetToast } from "./sheets.js";

/** Wait for the keyboard animation before scrolling the focused field into view (the kit's own reveal delay). */
const FIELD_REVEAL_MS = 400;

let revealTimer = 0;

function isTextField(node) {
  return node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement;
}

export function prefersTouchUi() {
  if (window.matchMedia?.("(pointer: coarse)")?.matches) return true;
  return navigator.maxTouchPoints > 0 && !!window.matchMedia?.("(hover: none)")?.matches;
}

/** The kit's measurements as one string, so the observer reacts to a viewport change and not to the app's own style writes. */
function kitReading() {
  const root = document.documentElement;
  const vars = ["--ak-kb-offset", "--ak-vv-height", "--ak-vv-top"].map((name) => root.style.getPropertyValue(name));
  return `${vars.join("|")}|${root.classList.contains("ak-kb-open")}`;
}

let lastReading = "";

/** The kit measured again: drop the sheet docking override, mirror kb-open (only with a tab bar), then dock, lift and reveal. */
function onKeyboardChange() {
  const reading = kitReading();
  if (reading === lastReading) return;
  lastReading = reading;
  const root = document.documentElement;
  root.style.removeProperty("--kb-offset");
  root.classList.toggle("kb-open", root.classList.contains("ak-kb-open") && !!document.querySelector(".tabbar"));
  if (state.chat) stickChatLog();
  anchorOpenSheet();
  liftSheetToast();
  const active = document.activeElement;
  if (isTextField(active)) scheduleReveal(active);
}

/** Pull a sheet down when bottom offset and a resized visual viewport both lift it. */
export function anchorOpenSheet() {
  // Not the GIF sheet: it is bottom: 0 inside the chat screen, which is already as tall as the visible viewport.
  const sheet = document.querySelector(".sheet:not(.gif-sheet)");
  const vv = window.visualViewport;
  if (!sheet || !vv) return;
  const gap = vv.height - sheet.getBoundingClientRect().bottom;
  if (gap <= 1) return;
  const current = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--kb-offset")) || 0;
  const next = Math.max(0, Math.round(current - gap));
  if (Math.abs(next - current) <= 1) return;
  document.documentElement.style.setProperty("--kb-offset", `${next}px`);
}

document.addEventListener("touchmove", (event) => {
  if (!document.documentElement.classList.contains("sheet-open")) return;
  const target = event.target;
  if (target instanceof Element && target.closest(".sheet, .guide, .sheet-scroll, .where-results")) return;
  event.preventDefault();
}, { passive: false });

function scheduleReveal(node) {
  window.clearTimeout(revealTimer);
  revealTimer = window.setTimeout(() => revealField(node), FIELD_REVEAL_MS);
}

function revealField(node) {
  if (!node.isConnected || document.activeElement !== node) return;
  // The GIF sheet sits in the chat screen, which already follows the visual viewport, so its field is always in view.
  // The poll sheet is the same (it carries the gif-sheet class). Scrolling here could only move the page or chat behind it.
  if (node.id === "gif-query" || node.closest(".gif-sheet")) return;
  if (node.id === "where-query") {
    scrollFieldAboveDock(node);
    revealWhereResults();
    return;
  }
  if (node.closest(".sheet")) {
    node.scrollIntoView({ block: "nearest", inline: "nearest" });
    scrollFieldAboveDock(node);
    return;
  }
  const form = node.closest("form");
  if (form) {
    scrollBottomIntoView(form);
    return;
  }
  node.scrollIntoView({ block: "nearest", inline: "nearest" });
}

/** The caption sitting on this field, not a label further up the same group. */
function captionLabel(node) {
  const label = node.closest(".sheet-group")?.querySelector(".sheet-label");
  if (!label) return null;
  const gap = node.getBoundingClientRect().top - label.getBoundingClientRect().bottom;
  if (gap < 0 || gap > 36) return null;
  return label;
}

/** Keep a focused sheet field above the pinned action bar and the keyboard.
 * The field's own label stays below the sheet intro, so help text does not cover it. */
function scrollFieldAboveDock(node) {
  const sheet = node.closest(".sheet");
  const dock = sheet?.querySelector(".sheet-dock");
  const head = sheet?.querySelector(".sheet-head");
  const scroller = sheet?.querySelector(".sheet-scroll") || scrollParent(node);
  const view = window.visualViewport;
  const viewTop = view?.offsetTop ?? 0;
  const viewBottom = viewTop + (view?.height ?? window.innerHeight);
  const margin = 12;
  const label = captionLabel(node);
  for (let pass = 0; pass < 2; pass += 1) {
    const dockTop = dock?.getBoundingClientRect().top ?? viewBottom;
    const headBottom = head?.getBoundingClientRect().bottom ?? viewTop;
    const limit = Math.min(dockTop, viewBottom) - margin;
    const floor = Math.max(viewTop + margin, headBottom + 12);
    const rect = node.getBoundingClientRect();
    const anchorTop = (label || node).getBoundingClientRect().top;
    let delta = 0;
    if (rect.bottom > limit) delta += rect.bottom - limit;
    if (anchorTop - delta < floor) delta -= floor - (anchorTop - delta);
    if (Math.abs(delta) <= 1) break;
    scroller.scrollBy({ top: delta, left: 0 });
  }
}

/** Minimum scroll so the form's bottom edge, including its submit button, clears the keyboard. */
function scrollBottomIntoView(element) {
  const viewHeight = window.visualViewport?.height ?? window.innerHeight;
  const overflow = element.getBoundingClientRect().bottom - (viewHeight - 12);
  if (overflow <= 1) return;
  scrollParent(element).scrollBy({ top: overflow, left: 0 });
}

/** Keep the Where? hit list above the dock and the keyboard, without pushing the search field under the sheet head. */
export function revealWhereResults() {
  const list = document.querySelector(".where-results");
  if (!list?.isConnected) return;
  const sheet = list.closest(".sheet");
  const dock = sheet?.querySelector(".sheet-dock");
  const head = sheet?.querySelector(".sheet-head");
  const query = document.getElementById("where-query");
  const view = window.visualViewport;
  const viewTop = view?.offsetTop ?? 0;
  const viewBottom = viewTop + (view?.height ?? window.innerHeight);
  const margin = 12;
  const limit = Math.min(dock?.getBoundingClientRect().top ?? viewBottom, viewBottom) - margin;
  const floor = Math.max(viewTop + margin, (head?.getBoundingClientRect().bottom ?? viewTop) + margin);
  const rect = list.getBoundingClientRect();
  const parent = sheet?.querySelector(".sheet-scroll") || scrollParent(list);
  if (rect.bottom > limit) {
    const anchor = (query || list).getBoundingClientRect().top;
    const delta = Math.min(rect.bottom - limit, anchor - floor);
    if (delta > 1) parent.scrollBy({ top: delta, left: 0 });
  } else if (rect.top < floor) {
    parent.scrollBy({ top: rect.top - floor, left: 0 });
  }
}

function scrollParent(element) {
  let node = element.parentElement;
  while (node) {
    const overflow = getComputedStyle(node).overflowY;
    if ((overflow === "auto" || overflow === "scroll") && node.scrollHeight > node.clientHeight + 1) return node;
    node = node.parentElement;
  }
  return document.scrollingElement || document.documentElement;
}

/**
 * The kit owns the visualViewport, resize, orientation and VirtualKeyboard listeners and the variables.
 * The app listens only to the kit's result (its style and class on <html>) and to focusin for its own field reveal.
 * hideTabbar is off: the kit's class stays set after the tab bar leaves the page (a chat), which would hide the
 * bar when it comes back, so the app mirrors it into kb-open (CSS hides .tabbar) only while a bar is on the page.
 */
export function bindKeyboard() {
  document.addEventListener("focusin", (event) => {
    if (isTextField(event.target)) scheduleReveal(event.target);
  });
  window.AppKit.keyboard.start({ tabbar: ".tabbar", hideTabbar: false, reveal: false });
  new MutationObserver(onKeyboardChange).observe(document.documentElement, { attributes: true, attributeFilter: ["style", "class"] });
  onKeyboardChange();
}
