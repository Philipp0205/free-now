// Outfit art at one fixed anchor on the single taco: hats on the top right, sunglasses on the face.
const SANTA = '<g transform="translate(96 34) rotate(18)"><path d="M-12 0Q-10-18 8-20Q10-10 12 0z" fill="#e53935"/>' +
  '<rect x="-14" y="-3" width="28" height="7" rx="3.5" fill="#fff"/><circle cx="9" cy="-21" r="4" fill="#fff"/></g>';
const PARTY = '<g transform="translate(96 34) rotate(18)"><path d="M-11 2L0-24 11 2z" fill="#ff6fa8"/>' +
  '<path d="M-6 -8L6-8 8-3-8-3z" fill="#ffe265"/><circle cx="0" cy="-25" r="3.5" fill="#4dd0e1"/></g>';
const SHADES = '<g transform="translate(83 66) rotate(-28) scale(1.01)"><rect x="-16" y="-13" width="14" height="10" rx="4" fill="#232433"/>' +
  '<rect x="2" y="-13" width="14" height="10" rx="4" fill="#232433"/><path d="M-2-9h4" stroke="#232433" stroke-width="2"/>' +
  '<path d="M-13-11l4 0M5-11l4 0" stroke="#fff" stroke-opacity=".5" stroke-width="1.6" stroke-linecap="round"/></g>';
const OUTFITS = { party: PARTY, santa: SANTA, shades: SHADES };

/** The one <g class="t-outfit"> layer for a list of outfit names (appended inside .t-body). */
export const outfitLayer = (names) =>
  `<g class="t-outfit">${names.map((name) => `<g class="t-outfit-${name}">${OUTFITS[name]}</g>`).join("")}</g>`;
