// Art of the two big forms, in the 124x124 viewBox (same shape of data as taco-art-small.js).
const STAR = "M0-7L2 -2 7 0 2 2 0 7-2 2-7 0-2-2Z";
const LIMB = 'fill="#FFD54A" stroke="#FFAA00" stroke-width="1.5"';

const HERO_CAPE = '<g class="t-cape"><path d="M20 44Q0 70 2 108Q14 100 22 114Q30 104 40 118L84 118Q96 110 104 116Q122 74 104 44Z" fill="#d81b60"/>' +
  '<path d="M30 46Q14 72 16 104Q26 98 32 108Q42 96 52 106L56 50Z" fill="#ad1457"/>' +
  '<circle cx="24" cy="46" r="4.5" fill="#ffc928"/><circle cx="100" cy="46" r="4.5" fill="#ffc928"/></g>';
const HERO_LEGS = '<g class="t-legs"><rect x="38" y="90" width="16" height="22" rx="6" fill="#FFAA00"/><rect x="70" y="90" width="16" height="22" rx="6" fill="#FFAA00"/>' +
  '<path d="M32 111H56V118Q56 121 52 121H36Q32 121 32 118Z" fill="#8d3b1a"/><path d="M68 111H92V118Q92 121 88 121H72Q68 121 68 118Z" fill="#8d3b1a"/></g>';
const HERO_ARM_L = `<rect class="t-arm-l" x="4" y="62" width="18" height="10" rx="5" ${LIMB} transform="rotate(24 22 67)"/>`;
const HERO_BELT = '<g class="t-belt"><path d="M24 74Q62 82 100 74L96 83Q62 91 28 83Z" fill="#6d3a1a"/>' +
  `<g transform="translate(62 82)"><circle r="8.5" fill="#ffc928" stroke="#e59a00" stroke-width="1.5"/><path d="${STAR}" transform="scale(.85)" fill="#fff"/></g></g>`;

const FLAME = '<path d="M30 64C12 62 2 46 4 22C14 30 22 34 26 40C24 28 28 18 34 10C40 30 44 46 46 60Z" fill="#ff6a2b"/>' +
  '<path d="M30 62C18 58 12 46 12 32C18 38 24 42 28 46C28 38 30 32 34 26C38 38 40 48 42 58Z" fill="#ffb300"/>' +
  '<path d="M32 60C26 56 24 48 26 42C30 46 34 50 36 56Z" fill="#ffe082"/>';
const WINGS = `<g class="t-wings">${FLAME}<g transform="translate(124 0) scale(-1 1)">${FLAME}</g></g>`;
const SHADOW = '<ellipse class="t-shadow" cx="62" cy="118" rx="30" ry="4.5" fill="#000" opacity=".2"/>';
const CROWN = '<g class="t-crown" transform="translate(48 41) rotate(-14) scale(1.2)"><path d="M-12 0L-14-14-7-7 0-17 7-7 14-14 12 0z" fill="#ffc928" stroke="#e59a00" stroke-width="1.5" stroke-linejoin="round"/>' +
  '<circle cx="0" cy="-5" r="2" fill="#e53935"/></g>';
const AURA = '<defs><radialGradient id="t-aura-g"><stop offset="0" stop-color="#ffe680" stop-opacity=".85"/><stop offset="1" stop-color="#ffd54a" stop-opacity="0"/></radialGradient></defs>' +
  '<circle class="t-aura" cx="62" cy="62" r="62" fill="url(#t-aura-g)"/>';
const SPARK_AT = [[10, 40, 0], [108, 22, 0.7], [116, 92, 1.4], [20, 104, 2]];
const AURA_SPARKS = SPARK_AT.map(([x, y, delay]) =>
  `<g transform="translate(${x} ${y})"><path class="t-aura-spark" style="animation-delay:${delay}s" d="${STAR}" fill="#fff6b0"/></g>`).join("");

export const BIG = {
  hero: {
    face: { x: 62, y: 58, s: 1.2 }, hat: { x: 68, y: 38, r: 12, s: 1 }, arm: [102, 58, 20, 10],
    band: { x: 62, y: 44, w: 92, h: 26, r: 1.5 },
    behind: HERO_CAPE + HERO_LEGS + HERO_ARM_L,
    back: [["#FFB803", "M8 42Q62 24 116 42C118 74 96 98 62 98C28 98 6 74 8 42Z"]],
    front: [
      ["#FFE265", "M14 46Q62 31 110 46C111 72 92 93 62 93C32 93 13 72 14 46Z"],
      ["#FFF3B0", "M24 52Q22 72 34 86Q28 70 30 54Z"],
    ],
    over: HERO_BELT,
  },
  legendary: {
    face: { x: 60, y: 72, s: 1.2 }, hat: { x: 82, y: 46, r: 22, s: 0.9 }, arm: [104, 66, 18, 10],
    band: { x: 60, y: 56, w: 64, h: 26, r: 1.35 },
    glow: AURA + AURA_SPARKS,
    behind: WINGS + SHADOW,
    back: [
      ["#E59A00", "M10 44Q60 22 110 44C114 82 92 108 60 108C28 108 6 82 10 44Z", "t-outer-shell"],
      ["#FFC928", "M16 46Q60 28 104 46C107 80 88 103 60 103C32 103 13 80 16 46Z"],
    ],
    front: [
      ["#FFE265", "M26 52Q60 38 94 52C95 78 80 97 60 97C40 97 25 78 26 52Z", "t-inner-shell"],
      ["#FFF3B0", "M32 58Q30 76 40 88Q35 74 37 60Z"],
    ],
    over: CROWN,
  },
};
