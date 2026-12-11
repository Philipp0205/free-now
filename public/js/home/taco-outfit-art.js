// Outfit art is drawn around the origin; each form's hat and face anchors place it (see taco-art-small.js, taco-art-big.js).
const SANTA = '<path d="M-12 0Q-10-18 8-20Q10-10 12 0z" fill="#e53935"/>' +
  '<rect x="-14" y="-3" width="28" height="7" rx="3.5" fill="#fff"/><circle cx="9" cy="-21" r="4" fill="#fff"/>';
const PARTY = '<path d="M-11 2L0-24 11 2z" fill="#ff6fa8"/>' +
  '<path d="M-6 -8L6-8 8-3-8-3z" fill="#ffe265"/><circle cx="0" cy="-25" r="3.5" fill="#4dd0e1"/>';
const SHADES = '<rect x="-16" y="-13" width="14" height="10" rx="4" fill="#232433"/>' +
  '<rect x="2" y="-13" width="14" height="10" rx="4" fill="#232433"/><path d="M-2-9h4" stroke="#232433" stroke-width="2"/>' +
  '<path d="M-13-11l4 0M5-11l4 0" stroke="#fff" stroke-opacity=".5" stroke-width="1.6" stroke-linecap="round"/>';
const HATS = { party: PARTY, santa: SANTA };

/** The anchor transform of one outfit: hats sit on the hat anchor, sunglasses on the face (eyes) anchor. */
function placed(name, { hat, face }) {
  if (name === "shades") return `translate(${face.x} ${face.y}) rotate(-28) scale(${face.s})`;
  return `translate(${hat.x} ${hat.y}) rotate(${hat.r}) scale(${hat.s})`;
}

/** The one <g class="t-outfit"> layer for a list of outfit names (appended inside .t-body) and a form's anchors. */
export const outfitLayer = (names, anchors) =>
  `<g class="t-outfit">${names.map((name) => `<g class="t-outfit-${name}" transform="${placed(name, anchors)}">${HATS[name] ?? SHADES}</g>`).join("")}</g>`;
