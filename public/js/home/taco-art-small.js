// Art of the three small forms, in the 124x124 viewBox. Each form is its own silhouette, not a scaled copy.
// face / hat: anchors { x, y, s } and { x, y, r, s }. band: where fillings sit. tilt: lean of the shell group.
// behind: drawn first (feet, arms), rear: behind the shell but leaning with it, over: on the shell, arm: [x, y, w, h].
const LIMB = 'fill="#FFD54A" stroke="#FFAA00" stroke-width="1.5"';

const BABY_PLEATS = '<g class="t-pleats" stroke="#FFAA00" stroke-width="2.4" stroke-linecap="round" fill="none"><path d="M60 64V55M50 65L46 58M70 65L74 58M42 76Q60 68 78 76"/></g>' +
  '<path class="t-twist" d="M53 61Q60 50 67 61Z" fill="#FFB803"/>';

const KID_FEET = '<g class="t-feet" fill="#DA8119"><ellipse cx="46" cy="113" rx="10" ry="5.5"/><ellipse cx="74" cy="113" rx="10" ry="5.5"/></g>';
const KID_SPROUT = '<g class="t-sprout"><path d="M50 52Q48 42 51 33" stroke="#558b2f" stroke-width="2.6" stroke-linecap="round" fill="none"/>' +
  '<path d="M51 34Q60 24 70 30Q60 38 51 34Z" fill="#7cb342"/><path d="M50 41Q42 34 35 38Q42 45 50 41Z" fill="#9ccc65"/></g>';

const TEEN_SHOES = '<g class="t-sneakers"><path d="M32 108Q32 106 36 106H52Q58 108 58 114V117H32Z" fill="#fff" stroke="#c9c9c9" stroke-width="1"/>' +
  '<path d="M66 108Q66 106 70 106H86Q92 108 92 114V117H66Z" fill="#fff" stroke="#c9c9c9" stroke-width="1"/>' +
  '<path d="M31 117H59V121H31ZM65 117H93V121H65Z" fill="#e53935"/><path d="M42 110H50M76 110H84" stroke="#e53935" stroke-width="2" stroke-linecap="round"/></g>';
const TEEN_ARM_L = `<rect class="t-arm-l" x="14" y="76" width="22" height="9" rx="4.5" ${LIMB} transform="rotate(-24 36 80)"/>`;
const TEEN_MOHAWK = '<path class="t-mohawk" d="M38 44L40 28L46 38L50 18L56 34L62 12L68 34L74 20L78 38L84 26L84 44Z" fill="#7cb342" stroke="#558b2f" stroke-width="1.6" stroke-linejoin="round"/>' +
  '<path d="M50 40L52 26L57 36L62 22L66 36L72 28L74 40Z" fill="#9ccc65"/>';
const TEEN_BAND = '<g class="t-sweatband"><path d="M31 56Q60 46 89 56L89 65Q60 55 31 65Z" fill="#e53935"/>' +
  '<path d="M88 57L102 52M88 62L103 64" stroke="#e53935" stroke-width="3.6" stroke-linecap="round"/></g>';

export const SMALL = {
  baby: {
    face: { x: 60, y: 92, s: 0.85 }, hat: { x: 64, y: 63, r: 12, s: 0.7 }, arm: [86, 90, 13, 8],
    back: [["#FFB803", "M60 60C86 60 96 82 93 100C90 116 74 121 60 121C46 121 30 116 27 100C24 82 34 60 60 60Z"]],
    front: [
      ["#FFE265", "M60 64C82 64 91 83 88.5 98C86 111 73 117 60 117C47 117 34 111 31.5 98C29 83 38 64 60 64Z"],
      ["#FFD54A", "M31.5 98C34 111 47 117 60 117C73 117 86 111 88.5 98C80 107 70 109 60 109C50 109 40 107 31.5 98Z"],
    ],
    over: BABY_PLEATS,
  },
  kid: {
    face: { x: 60, y: 82, s: 1 }, hat: { x: 70, y: 48, r: 12, s: 0.8 }, arm: [90, 76, 16, 9],
    band: { x: 60, y: 52, w: 62, h: 14, r: 1 },
    behind: KID_FEET,
    back: [["#FFB803", "M22 54Q60 42 98 54C98 88 82 110 60 110C38 110 22 88 22 54Z"]],
    front: [
      ["#FFE265", "M26 57Q60 48 94 57C94 84 80 106 60 106C40 106 26 84 26 57Z"],
      ["#FFD54A", "M32 84C38 100 48 106 60 106C72 106 82 100 88 84C80 94 70 98 60 98C50 98 40 94 32 84Z"],
    ],
    over: KID_SPROUT,
  },
  teen: {
    face: { x: 64, y: 80, s: 1 }, hat: { x: 71, y: 33, r: 18, s: 0.9 }, arm: [90, 78, 16, 9],
    band: { x: 60, y: 44, w: 50, h: 16, r: 1.1 }, tilt: "rotate(8 60 108)",
    behind: TEEN_SHOES + TEEN_ARM_L,
    rear: TEEN_MOHAWK,
    back: [["#FFB803", "M30 42Q60 30 90 42C92 78 80 104 60 104C40 104 28 78 30 42Z"]],
    front: [
      ["#FFE265", "M34 46Q60 36 86 46C87 76 76 100 60 100C44 100 33 76 34 46Z"],
      ["#FFF3B0", "M40 54Q38 76 46 92Q41 76 43 56Z"],
    ],
    over: TEEN_BAND,
  },
};
