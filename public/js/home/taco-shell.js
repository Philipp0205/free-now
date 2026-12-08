const LETTUCE = '<path d="M24 60q4-18 12-9q6-16 14-4q7-14 14-2q8-12 14 2q8-8 12 6q5 0 4 7z" fill="#6cc24a"/>';
const MEAT = '<ellipse cx="46" cy="58" rx="12" ry="6" fill="#8a4b2a"/><ellipse cx="72" cy="59" rx="13" ry="6" fill="#8a4b2a"/>';
const BITS =
  '<rect x="54" y="46" width="9" height="5" rx="2" fill="#ffd84d" transform="rotate(-20 58 48)"/>' +
  '<rect x="82" y="50" width="9" height="5" rx="2" fill="#ffd84d" transform="rotate(25 86 52)"/>' +
  '<circle cx="64" cy="54" r="5" fill="#e23b3b"/><circle cx="92" cy="58" r="4" fill="#e23b3b"/>';
const WALL = 'stroke="#c4761a" stroke-width="3" stroke-linejoin="round"';
const SHINE = 'fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="4" stroke-linecap="round"';

const SHELL =
  '<g transform="translate(62 73) scale(1.2) translate(-62 -73)"><g class="t-shell">' +
  `<path d="M14 38Q14 108 62 108Q110 108 110 38Q62 62 14 38Z" fill="#e0a12a" ${WALL}/>` +
  `<g class="t-fill">${LETTUCE}${MEAT}${BITS}</g>` +
  `<path d="M22 54Q24 102 62 102Q100 102 102 54Q62 74 22 54Z" fill="#f6c453" ${WALL}/>` +
  `<path d="M32 68Q36 90 54 94" ${SHINE}/></g></g>`;

/** Turn the home Now button into the golden taco shell (art is aria-hidden). */
export function tacoShell(btn) {
  btn.classList.add("taco-shell");
  btn.insertAdjacentHTML("beforeend", `<svg class="t-art" viewBox="0 0 124 124" aria-hidden="true">${SHELL}</svg>`);
  return btn;
}
