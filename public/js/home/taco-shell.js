const WALL = 'stroke="#c4761a" stroke-width="3" stroke-linejoin="round"';
const DARK = 'stroke="#5a2d0c" stroke-width="2.6" stroke-linecap="round" fill="none"';

// Back shell: half moon, flat open edge faces the top left. Fillings spill over that edge.
const BACK = `<path class="t-shell" d="M12 84A50 50 0 0 0 88 18Q44 62 12 84Z" fill="#e0a12a" ${WALL}/>`;
const LETTUCE = [[14, 74], [24, 63], [35, 52], [46, 42], [57, 32], [68, 23], [79, 15]]
  .map(([x, y]) => `<circle cx="${x - 4}" cy="${y - 4}" r="8" fill="#6cc24a"/>`).join("");
const FILL =
  `<g class="t-fill">${LETTUCE}` +
  '<ellipse cx="30" cy="66" rx="11" ry="7" fill="#8a4b2a" transform="rotate(-40 30 66)"/>' +
  '<ellipse cx="50" cy="48" rx="11" ry="7" fill="#8a4b2a" transform="rotate(-40 50 48)"/>' +
  '<ellipse cx="68" cy="32" rx="9" ry="6" fill="#8a4b2a" transform="rotate(-40 68 32)"/>' +
  '<path d="M38 50l9-7 3 9zM60 34l9-7 3 9z" fill="#ffd84d"/>' +
  '<circle cx="22" cy="58" r="5" fill="#e23b3b"/><circle cx="57" cy="40" r="5" fill="#e23b3b"/></g>';

// Front flap covers the lower right and carries the face and the arm.
const FRONT = `<path class="t-front" d="M20 88A47 47 0 0 0 91 28Q58 66 20 88Z" fill="#f6c453" ${WALL}/>`;
const ARM = `<rect class="t-arm" x="86" y="70" width="19" height="8" rx="4" fill="#f6c453" ${WALL}/>`;
const CHEEKS = '<g class="t-cheeks" fill="#ff8fb1"><ellipse cx="46" cy="84" rx="4.5" ry="3"/><ellipse cx="80" cy="84" rx="4.5" ry="3"/></g>';
const EYES_CLOSED = `<g class="t-eyes-closed"><path d="M50 76q4 4 8 0M70 76q4 4 8 0" ${DARK}/></g>`;
const EYES_OPEN =
  '<g class="t-eyes-open"><circle cx="54" cy="75" r="4.2" fill="#3a1d08"/><circle cx="74" cy="75" r="4.2" fill="#3a1d08"/>' +
  '<circle cx="55.4" cy="73.6" r="1.4" fill="#fff"/><circle cx="75.4" cy="73.6" r="1.4" fill="#fff"/></g>';
const MOUTH = `<path d="M60 83q4 4 8 0" ${DARK}/>`;

const ZS = [[94, 42, 13], [102, 30, 16], [108, 18, 19]]
  .map(([x, y, size]) => `<text class="t-z" x="${x}" y="${y}" font-size="${size}" font-weight="800" fill="#e3166b">z</text>`).join("");
const STAR = "M0-7L2 -2 7 0 2 2 0 7-2 2-7 0-2-2Z";
const SPARKLES = [[10, 26], [34, 6], [104, 58]]
  .map(([x, y]) => `<g transform="translate(${x} ${y})"><path class="t-sparkle" d="${STAR}" fill="#fff6b0"/></g>`).join("");

const MASCOT =
  `<g transform="translate(8 6)"><g class="t-body">${BACK}${FILL}${FRONT}${CHEEKS}${EYES_CLOSED}${EYES_OPEN}${MOUTH}${ARM}</g>` +
  `${ZS}${SPARKLES}</g>`;

/** Turn the home Now button into the sleepy taco mascot (art is aria-hidden). */
export function tacoShell(btn) {
  btn.classList.add("taco-shell");
  btn.insertAdjacentHTML("beforeend", `<svg class="t-art" viewBox="0 0 124 124" aria-hidden="true">${MASCOT}</svg>`);
  return btn;
}
