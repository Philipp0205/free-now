/**
 * Picks up a new Spontaco build while the app stays open. sw/sw.js already skipWaiting()s and claim()s, so a new worker
 * takes over by itself, but the page keeps running the old JS until it reloads. The kit's AppKit.sw.autoReload looks for
 * a new worker (a pull to refresh, or coming back to the app at most once a minute) and reloads into it once canReload
 * says it is safe. The rules are Spontaco's: not while a field has focus, not while the composer or a sheet holds text
 * that was not sent, not while a chat is open (the reload would drop the person back on the main page), and not while
 * the What's New sheet is open (it is marked seen when it opens, so a reload would wipe it for good).
 * Nothing here touches the DOM or the app state at import, so the unit tests can load it in node.
 */

const NOT_TEXT = new Set(["button", "checkbox", "color", "file", "hidden", "image", "radio", "range", "reset", "submit"]);

/** A field the person types into: a text-like input, a textarea or an editable element. */
export function isTypingTarget(node) {
  if (!node) return false;
  const tag = String(node.tagName || "").toUpperCase();
  if (tag === "TEXTAREA") return true;
  if (tag === "INPUT") return !NOT_TEXT.has(String(node.type || "text").toLowerCase());
  return Boolean(node.isContentEditable);
}

/** Text in the composer or a sheet that was not sent or saved, or a chat message still waiting to go out. */
export function hasUnsentInput({ drafts = [], queued = false } = {}) {
  return Boolean(queued) || drafts.some((value) => String(value ?? "").trim() !== "");
}

/** A reload is safe when nobody is typing, nothing unsent would be lost and no chat or What's New sheet is open (a reload would close it). */
export function canReloadNow({ typing = false, unsent = false, chatOpen = false } = {}) {
  return !typing && !unsent && !chatOpen;
}

/** What the page holds right now: is a field focused, is a chat or the What's New sheet open (chatOpen), and is there text that would be lost on a reload. */
export function readGuard(state, doc = document) {
  const sheetFields = [...doc.querySelectorAll(".sheet input, .sheet textarea")].filter((field) => isTypingTarget(field) && !field.readOnly);
  return {
    typing: isTypingTarget(doc.activeElement),
    chatOpen: Boolean(state.chat) || state.sheet === "whats-new",
    unsent: hasUnsentInput({
      drafts: [state.chatDraft, doc.getElementById("chat-input")?.value, ...sheetFields.map((field) => field.value)],
      queued: Boolean(state.chatQueue),
    }),
  };
}

let auto = null;

/** Register the worker and start the kit's update watch. getState returns the app's state object. */
export function initAppUpdates(getState) {
  if (auto || !("serviceWorker" in navigator)) return;
  navigator.serviceWorker.register("/sw.js").catch(() => {});
  // The kit also checks when the page becomes visible again (at most once a minute) and reloads once a new worker has taken over.
  auto = window.AppKit.sw.autoReload({ canReload: () => canReloadNow(readGuard(getState())) });
  // A field losing focus is a safe moment. Focus moves after focusout, so look a tick later.
  document.addEventListener("focusout", () => setTimeout(() => auto?.retry(), 50));
}

/** Check for a new build now (a pull passes force). Resolves true when a new build is installed. */
export function checkForUpdate(options) {
  return auto ? auto.checkNow(options) : Promise.resolve(false);
}

/** Hold a found build's reload until the returned function is called. A no-op without a worker. */
export function holdUpdateReload() {
  return auto ? auto.holdReload() : () => {};
}
