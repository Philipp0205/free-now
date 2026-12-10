// Svg strings for each evolution form. Coordinates are in the 124x124 viewBox; the form anchors at the bottom centre.
const STAR = "M0-7L2 -2 7 0 2 2 0 7-2 2-7 0-2-2Z";
const dot = (fill, x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`;
const star = (x, y, fill, cls = "", style = "") =>
  `<g transform="translate(${x} ${y})"><path ${cls ? `class="${cls}"` : ""} ${style ? `style="${style}"` : ""} d="${STAR}" fill="${fill}"/></g>`;

const CAPE = '<path d="M34 62Q-4 80 0 122L60 122Q46 96 56 68z" fill="#d81b60"/><path d="M34 62Q8 84 12 122L26 122Q20 92 42 70z" fill="#ad1457"/>';
const AURA = '<defs><radialGradient id="t-aura-g"><stop offset="0" stop-color="#ffe680" stop-opacity=".85"/><stop offset="1" stop-color="#ffd54a" stop-opacity="0"/></radialGradient></defs>' +
  '<circle class="t-aura" cx="62" cy="70" r="66" fill="url(#t-aura-g)"/>';
const SPROUT = '<path d="M68 30Q68 22 66 18" stroke="#558b2f" stroke-width="2.4" stroke-linecap="round" fill="none"/>' +
  '<path d="M66 20Q58 14 55 20Q61 25 66 20zM66 19Q74 12 78 18Q72 24 66 19z" fill="#7cb342"/>';
const BITS = dot("#7cb342", 66, 31, 4.4) + dot("#9ccc65", 71, 29, 3) + dot("#e53935", 80, 29, 3.8) + dot("#ff8a80", 79, 28, 1.1);
const TUFT = '<path class="t-tuft" d="M62 28Q60 20 64 17M67 27Q67 18 71 15M73 28Q76 21 80 20" stroke="#7cb342" stroke-width="3" stroke-linecap="round" fill="none"/>';
const MORE = dot("#ffca28", 90, 31, 3.4) + dot("#e53935", 56, 36, 3.4) + dot("#9ccc65", 85, 26, 3.2);
const BOLD = dot("#ffca28", 90, 31, 4) + dot("#e53935", 56, 36, 4) + dot("#7cb342", 85, 26, 4) + dot("#ff8a80", 72, 24, 3);
const HEADBAND = '<path d="M62 52Q82 36 108 40L108 47Q84 44 66 60z" fill="#e53935"/><path d="M108 40L118 34M108 46L119 48" stroke="#e53935" stroke-width="3.4" stroke-linecap="round"/>';
const BADGE = `<g transform="translate(52 86)"><circle r="8.5" fill="#ffc928" stroke="#e59a00" stroke-width="1.5"/><path d="${STAR}" transform="scale(.85)" fill="#fff"/></g>`;
const CROWN = '<g transform="translate(46 28) rotate(-14)"><path d="M-12 0L-14-14-7-7 0-17 7-7 14-14 12 0z" fill="#ffc928" stroke="#e59a00" stroke-width="1.5" stroke-linejoin="round"/>' +
  '<circle cx="0" cy="-5" r="2" fill="#e53935"/></g>';
const AURA_SPARKS = [[10, 40, 0], [108, 22, 0.7], [116, 92, 1.4], [20, 104, 2]]
  .map(([x, y, delay]) => star(x, y, "#fff6b0", "t-aura-spark", `animation-delay:${delay}s`)).join("");

// scale (x, y), tilt in degrees, art drawn behind the taco, art on the taco (inside .t-body)
const FORM_ART = {
  baby: { x: 0.7, y: 0.64, tilt: 0, behind: "", deco: SPROUT },
  kid: { x: 0.8, y: 0.8, tilt: 0, behind: "", deco: BITS + TUFT },
  teen: { x: 0.92, y: 0.92, tilt: -5, behind: "", deco: BITS + MORE + HEADBAND },
  hero: { x: 1, y: 1, tilt: 0, behind: CAPE, deco: BOLD + BADGE },
  legendary: { x: 1.12, y: 1.12, tilt: 0, behind: AURA, deco: BOLD + BADGE + CROWN + AURA_SPARKS },
};

/** The wrapper open tag: scales and tilts the taco around the bottom centre. */
export function formOpen(form) {
  const { x, y, tilt } = FORM_ART[form];
  const turn = tilt ? ` rotate(${tilt})` : "";
  return `<g class="t-form t-form-${form}" transform="translate(62 124)${turn} scale(${x} ${y}) translate(-62 -124)">${FORM_ART[form].behind}`;
}

/** The <g class="t-deco"> layer that rides inside .t-body. */
export const formDeco = (form) => `<g class="t-deco">${FORM_ART[form].deco}</g>`;

/** The evolution flash: a soft glow ring and a ring of sparkles bursting out (CSS animates them). */
export function evolveBurst() {
  const sparks = Array.from({ length: 8 }, (_, i) => {
    const a = (i / 8) * Math.PI * 2;
    const style = `--dx:${Math.round(Math.cos(a) * 52)}px;--dy:${Math.round(Math.sin(a) * 52)}px`;
    return star(62, 70, "#fff6b0", "t-evolve-spark", style);
  }).join("");
  return `<g class="t-evolve"><circle class="t-evolve-glow" cx="62" cy="70" r="58" fill="none" stroke="#ffe680" stroke-width="6"/>${sparks}</g>`;
}
