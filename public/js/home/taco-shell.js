// The Now button taco: one shared face and effects, built on the art of the current evolution form.
import { formAnchors, formArm, formLayers } from "./taco-form-art.js";
import { outfitLayer } from "./taco-outfit-art.js";

export const STAR = "M0-7L2 -2 7 0 2 2 0 7-2 2-7 0-2-2Z";
export const TEAR = "M0-7C3.5-2 6 1.5 6 4.5a6 6 0 0 1-12 0C-6 1.5-3.5-2 0-7Z";

const INK = 'stroke="#4a2208" stroke-width="2.2" stroke-linecap="round" fill="none"';
const CHEEKS = '<g class="t-cheeks" fill="#ff8fb1"><ellipse cx="-16" cy="0" rx="3.6" ry="2.4"/><ellipse cx="16" cy="0" rx="3.6" ry="2.4"/></g>';
const EYES_CLOSED = `<g class="t-eyes-closed"><path d="M-12-6q3 3.5 6 0M6-6q3 3.5 6 0M-4 4q4 3.5 8 0" ${INK}/></g>`;
const EYES_OPEN =
  '<g class="t-eyes-open"><ellipse cx="-9" cy="-7" rx="2.6" ry="3.6" fill="#1c0e04"/><ellipse cx="9" cy="-7" rx="2.6" ry="3.6" fill="#1c0e04"/>' +
  '<circle class="t-hl" cx="-8.2" cy="-8.4" r="1" fill="#fff"/><circle class="t-hl" cx="9.8" cy="-8.4" r="1" fill="#fff"/>' +
  '<path d="M-10 1h20c0 8-4.5 13-10 13s-10-5-10-13z" fill="#5b2a10"/><path d="M-5.5 11.2q5.5-4.4 11 0q-2.6 3.4-5.5 3.4t-5.5-3.4z" fill="#ff7a9a"/></g>';
const EYE_HL = '<circle class="t-hl" cx="-8.2" cy="-8.4" r="1" fill="#fff"/><circle class="t-hl" cx="9.8" cy="-8.4" r="1" fill="#fff"/>';
// Mood faces (shown by a mood-* class on the button, see "Taco mood faces" in styles.css).
const EYES_DOTS = `<g class="t-eyes-dots"><ellipse cx="-9" cy="-7" rx="2.6" ry="3.6" fill="#1c0e04"/><ellipse cx="9" cy="-7" rx="2.6" ry="3.6" fill="#1c0e04"/>${EYE_HL}</g>`;
const EYES_BIG =
  '<g class="t-eyes-big"><ellipse cx="-9" cy="-7" rx="3.6" ry="4.8" fill="#1c0e04"/><ellipse cx="9" cy="-7" rx="3.6" ry="4.8" fill="#1c0e04"/>' +
  `<circle class="t-hl" cx="-7.8" cy="-9" r="1.4" fill="#fff"/><circle class="t-hl" cx="10.2" cy="-9" r="1.4" fill="#fff"/><path d="${STAR}" transform="translate(17 -16) scale(.55)" fill="#fff6b0"/></g>`;
const SMILE = `<path class="t-mouth t-m-smile" d="M-5 5q5 4 10 0" ${INK}/>`;
const MOUTHS =
  SMILE +
  '<g class="t-mouth t-m-hungry"><ellipse cx="0" cy="7" rx="3" ry="3.4" fill="#5b2a10"/><path class="t-drool" d="M2.4 9.5q1.8 2.4 0 4q-1.8-1.6 0-4z" fill="#8fd3f5"/></g>' +
  '<path class="t-mouth t-m-wide" d="M-9 2h18c0 7-4 11-9 11s-9-4-9-11z" fill="#5b2a10"/>' +
  `<path class="t-mouth t-m-sad" d="M-5 11q5-5 10 0" ${INK}/>`;
const SAD_BITS = `<path class="t-brows" d="M-13-12l8 3M13-12l-8 3" ${INK}/><path class="t-tear" transform="translate(-14 1) scale(.7)" fill="#6cc7f0" d="${TEAR}"/>`;
const FACE_PARTS = CHEEKS + EYES_CLOSED + EYES_OPEN + EYES_DOTS + EYES_BIG + MOUTHS + SAD_BITS;

const ZS = [[98, 24, 11], [105, 15, 13], [111, 6, 15]]
  .map(([x, y, size]) => `<text class="t-z" x="${x}" y="${y}" font-size="${size}" font-weight="800" fill="#e3166b">z</text>`).join("");
const SPARKLES = [[10, 26], [34, 6], [10, 56]]
  .map(([x, y]) => `<g transform="translate(${x} ${y})"><path class="t-sparkle" d="${STAR}" fill="#fff6b0"/></g>`).join("");

// The face keeps its own -28 degree tilt; each form only moves and scales it (translate and scale).
const faceAt = ({ x, y, s }, parts) => `<g class="t-face" transform="translate(${x} ${y}) rotate(-28) scale(${s})">${parts}</g>`;

/** A quiet face (dot eyes, smile) for still pictures such as the level sheet. */
export const plainFace = (anchor) => faceAt(anchor, CHEEKS + EYES_DOTS + SMILE);

/** One form's body (shell, fillings, accessories, arm, shared face, outfit) inside the effects wrapper. */
function mascot(form, level, outfits) {
  const anchors = formAnchors(form);
  const body = formLayers(form, level, true) + formArm(form) + faceAt(anchors.face, FACE_PARTS) + outfitLayer(outfits, anchors);
  return `<g class="t-fx"><g class="t-body t-form-${form}">${body}</g>${ZS}${SPARKLES}</g>`;
}

/** Turn the home Now button into the sleepy taco mascot of a form and level (art is aria-hidden). */
export function tacoShell(btn, form = "baby", level = 0, outfits = []) {
  btn.classList.add("taco-shell");
  btn.insertAdjacentHTML("beforeend", `<svg class="t-art" viewBox="0 0 124 124" aria-hidden="true">${mascot(form, level, outfits)}</svg>`);
  return btn;
}
