// Same thresholds as the chat swipe-to-reply in chat.js, but leftwards.
const SWIPE_DISMISS_PX = 40;
const SWIPE_MAX_PX = 72;
const SWIPE_DRIFT_PX = 40;
const LEAVE_MS = 160;

/** Touch: a short swipe left on an alert row dismisses it. Up or down is a scroll and lets go. */
export function swipeToDismiss(row, onDismiss) {
  let swipe = null;
  let usedAt = 0;

  const paint = (dx) => {
    row.classList.toggle("swiping", dx > 0);
    row.classList.toggle("swipe-ready", dx >= SWIPE_DISMISS_PX);
    row.style.setProperty("--swipe", `${-dx}px`);
  };
  const drop = () => {
    swipe = null;
    paint(0);
  };

  row.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "mouse" || event.target.closest?.(".alert-dismiss")) return;
    swipe = { x: event.clientX, y: event.clientY, dx: 0, on: false };
  });
  row.addEventListener("pointermove", (event) => {
    if (!swipe) return;
    const dx = swipe.x - event.clientX;
    const up = Math.abs(event.clientY - swipe.y);
    const vertical = swipe.on ? up > SWIPE_DRIFT_PX || up > Math.abs(dx) : up > 30 && up > Math.abs(dx) * 2;
    if (vertical) {
      drop();
      return;
    }
    if (!swipe.on && dx > 10 && dx > up) swipe.on = true;
    if (!swipe.on) return;
    swipe.dx = Math.max(0, Math.min(dx, SWIPE_MAX_PX));
    paint(swipe.dx);
  });
  row.addEventListener("pointerup", () => {
    const done = swipe;
    drop();
    if (!done?.on || done.dx < SWIPE_DISMISS_PX) return;
    usedAt = Date.now();
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) {
      onDismiss();
      return;
    }
    row.classList.add("alert-leaving");
    setTimeout(onDismiss, LEAVE_MS);
  });
  row.addEventListener("pointercancel", drop);
  // The click a finger lift may fire after a swipe is not a tap on the row.
  row.addEventListener("click", (event) => {
    if (Date.now() - usedAt < 350) event.stopPropagation();
  }, true);
}
