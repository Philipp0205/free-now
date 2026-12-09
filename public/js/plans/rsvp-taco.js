import { miniTaco, sadTaco, sparkle, teardrop } from "../home/taco-mini.js";
import { TACO_FALLBACK_MS, tacoKind, tacoParticles } from "./rsvp-taco-plan.js";

const ART = { taco: miniTaco, sad: sadTaco, spark: sparkle, tear: teardrop };

/** One particle: a span with its art and the custom properties the css keyframes read. */
function particle({ type, dx, dy, rot, size, delay }) {
  const node = document.createElement("span");
  node.className = `rt-p rt-${type}`;
  node.style.cssText = `--dx:${dx}px;--dy:${dy}px;--rot:${rot}deg;--s:${size}px;--delay:${delay}ms`;
  node.innerHTML = ART[type]();
  return node;
}

/**
 * A one-shot taco reaction at the pressed button's box: happy for "in", sad for "declined".
 * It lives on document.body, so a re-render never replays it, never takes a tap, and removes itself.
 * Reduced motion makes nothing at all.
 */
export function playRsvpTaco(rect, reply) {
  const kind = tacoKind(reply);
  if (!kind || !rect || window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) return;
  const root = document.createElement("div");
  root.className = `rsvp-taco rsvp-taco-${kind}`;
  root.setAttribute("aria-hidden", "true");
  root.style.cssText = `left:${rect.left}px;top:${rect.top}px;width:${rect.width}px;height:${rect.height}px`;
  root.append(...tacoParticles(kind).map(particle));
  const done = () => root.remove();
  root.addEventListener("animationend", (event) => { if (event.target === root) done(); });
  setTimeout(done, TACO_FALLBACK_MS);
  document.body.append(root);
}
