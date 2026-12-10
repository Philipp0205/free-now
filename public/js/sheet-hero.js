/*
 * Hero morph for the event details sheet: tapping a card grows it into the sheet, closing shrinks the sheet back.
 * Inert clones play in ONE persistent stage iframe (a separate document, so locators never find a second .sheet-full).
 * The stage is built once, lazily or at idle, with the stylesheets adopted once, and stays connected but hidden
 * between morphs so its style data stays warm (a fresh iframe cost WebKit ~85ms of main-thread block).
 * Browser view transitions are not used: they swallow taps and drags, and WebKit drew ghosted frames.
 * Only transform, opacity and clip-path animate, never layout. A full-viewport clip container animates clip-path from
 * the card's rect to the sheet's rect. The card clone and the sheet clone sit at their natural on-screen rects and
 * never move; the card's text fades out early and the sheet fades in late, so the two titles never show together.
 * The cover photo is its own clone that travels with a transform from the card's cover to the sheet's cover.
 * Without a card on screen, a ready stage, or under reduced motion, nothing is cloned and the caller does what it
 * always did.
 */

export const HERO_CLASS = "event-hero";
export const HERO_LAYER_CLASS = "event-hero-layer";
const HERO_MS = 300;
const GUARD_MS = 1200;
const DECODE_CAP_MS = 250;
const OPEN_EASING = "cubic-bezier(.4, 0, .2, 1)";
const CLOSE_EASING = "cubic-bezier(.4, 0, .2, 1)";
const COVER = ".event-photo";

/** The one stage: { layer, doc }. Null until it is built. */
let stage = null;

/** The running morph: { opening, hidden, animations, timer }. Null when idle. */
let active = null;

/** Live images behind the data-hero-img marks on clones. Marks survive importNode into the iframe. */
const liveImages = [];

/** Selector for the card or compact row of one event. */
export function cardSelector(kind, id) {
  const safe = String(id).replace(/["\\]/g, "\\$&");
  return `:is(article.card, button.compact-row)[data-${kind}="${safe}"]`;
}

/** True when a rect (document scrolled by scrollY) is at least partly inside the view. */
export function onScreen(rect, view, scrollY = 0) {
  if (!rect || !(rect.width > 0) || !(rect.height > 0)) return false;
  const top = rect.top - scrollY;
  const bottom = rect.bottom - scrollY;
  return bottom > 0 && top < view.height && rect.right > 0 && rect.left < view.width;
}

/** A hero needs motion allowed and a card to grow from. */
export function canHero({ reduced, card }) {
  return Boolean(!reduced && card);
}

/** CSS clip-path that shows exactly `rect` ({ left, top, width, height }) of a full-viewport box. */
export function insetOf(rect, view, radius = "0px") {
  const edge = (value) => `${Math.round(value * 100) / 100}px`;
  const right = view.width - (rect.left + rect.width);
  const bottom = view.height - (rect.top + rect.height);
  return `inset(${edge(rect.top)} ${edge(right)} ${edge(bottom)} ${edge(rect.left)} round ${radius || "0px"})`;
}

/** Opacity keyframes that hold 0 or 1 and change linearly between the given [offset, opacity] points. */
export function fadeFrames(points) {
  return points.map(([offset, opacity]) => ({ offset, opacity }));
}

function reduced() {
  return Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches);
}

function rectOf(node) {
  const r = node.getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height };
}

/** The first card of this event that shows on screen, or null. */
function findCard(kind, id, scrollY = 0) {
  const view = { width: window.innerWidth, height: window.innerHeight };
  const cards = [...document.querySelectorAll(cardSelector(kind, id))];
  return cards.find((card) => onScreen(card.getBoundingClientRect(), view, scrollY)) || null;
}

function sheetPanel() {
  return document.querySelector(".sheet.sheet-full");
}

/** True while an open is still running: a second tap on the card in that time is a double tap and does nothing. */
export function heroOpening() {
  return Boolean(active && active.opening);
}

/** The stage's hidden outer box, without its iframe. Null until it is placed. */
let layerBox = null;

/** Places the empty stage box once. It holds no document, so nothing on the page can tell it is there. */
function placeLayerBox() {
  if (layerBox) return layerBox;
  const layer = document.createElement("div");
  layer.className = HERO_LAYER_CLASS;
  layer.setAttribute("aria-hidden", "true");
  Object.assign(layer.style, { position: "fixed", inset: "0", pointerEvents: "none", zIndex: "2000", visibility: "hidden", opacity: "0" });
  document.body.append(layer);
  layerBox = layer;
  return layer;
}

/**
 * Builds the stage once: the iframe with the page's stylesheets adopted goes into the stage box. Returns it, or null on failure.
 * The iframe is made on the first pointer press or the first morph, never at launch.
 */
function buildStage() {
  if (stage) return stage;
  try {
    const layer = placeLayerBox();
    const frame = document.createElement("iframe");
    frame.tabIndex = -1;
    frame.setAttribute("aria-hidden", "true");
    Object.assign(frame.style, { position: "absolute", inset: "0", width: "100%", height: "100%", border: "0", pointerEvents: "none", background: "transparent" });
    layer.append(frame);
    const doc = frame.contentDocument;
    // Copy the rules into constructed sheets: cloned <link> elements load late and show unstyled frames.
    const sheets = [];
    for (const sheet of document.styleSheets) {
      try {
        const copy = new doc.defaultView.CSSStyleSheet();
        copy.replaceSync([...sheet.cssRules].map((rule) => rule.cssText).join("\n"));
        sheets.push(copy);
      } catch {
        /* a stylesheet we cannot read (cross-origin) is skipped */
      }
    }
    doc.adoptedStyleSheets = sheets;
    stage = { layer, doc };
  } catch {
    stage = null;
  }
  return stage;
}

/** Places the empty stage box when the browser is idle. */
export function prewarmHero() {
  const run = () => placeLayerBox();
  if (window.requestIdleCallback) window.requestIdleCallback(run, { timeout: 3000 });
  else setTimeout(run, 500);
}

if (typeof document !== "undefined") {
  if (document.readyState === "complete") prewarmHero();
  else window.addEventListener("load", prewarmHero, { once: true });
  // The first press comes before the click that opens the sheet, so the iframe is warm by the time the morph starts.
  document.addEventListener("pointerdown", () => buildStage(), { capture: true, passive: true });
}

/** The stage, built now if it is not yet. Null only when it cannot be built. */
function readyStage() {
  return buildStage();
}

function setShown(on) {
  stage.layer.dataset.hero = on ? "on" : "off";
  stage.layer.style.visibility = on ? "visible" : "hidden";
  stage.layer.style.opacity = on ? "1" : "0";
}

function unhide(run) {
  run.hidden.forEach(([node, value]) => {
    node.style.opacity = value;
  });
  run.hidden = [];
}

/** Ends the running morph: hides the stage, empties it and shows what it covered. */
export function abortHero() {
  if (!active) return;
  const run = active;
  active = null;
  clearTimeout(run.timer);
  run.animations.forEach((animation) => animation.cancel());
  setShown(false);
  stage.doc.body.replaceChildren();
  unhide(run);
  document.documentElement.classList.remove(HERO_CLASS);
}

// The live element is covered by the clones. Opacity 0, not visibility hidden: it still takes taps.
function hide(run, node) {
  run.hidden.push([node, node.style.opacity]);
  node.style.opacity = "0";
}

/** After a clone is in the iframe, swap its images for canvases drawn there, so WebKit paints them on the first frame. */
function canvasImages(owner, root) {
  for (const img of [...(root.matches?.("img") ? [root] : []), ...root.querySelectorAll("img")]) {
    const live = liveImages[Number(img.dataset.heroImg)] || img;
    delete img.dataset.heroImg;
    if (!live.complete || !(live.naturalWidth > 0)) continue;
    const canvas = owner.createElement("canvas");
    canvas.width = live.naturalWidth;
    canvas.height = live.naturalHeight;
    try {
      canvas.getContext("2d").drawImage(live, 0, 0);
    } catch {
      continue;
    }
    for (const attr of ["class", "style"]) if (img.hasAttribute(attr)) canvas.setAttribute(attr, img.getAttribute(attr));
    // Size it like the img it replaces: the img rules (width/height 100%, object-fit) do not match a canvas.
    const css = getComputedStyle(img);
    Object.assign(canvas.style, { display: "block", width: "100%", height: "100%", objectFit: css.objectFit, objectPosition: css.objectPosition });
    img.replaceWith(canvas);
  }
}

/** An inert copy of `node` without ids, so labels and focus never point into the stage. */
function cloneOf(node) {
  const clone = node.cloneNode(true);
  clone.removeAttribute("id");
  clone.querySelectorAll("[id]").forEach((child) => child.removeAttribute("id"));
  clone.setAttribute("inert", "");
  // Remember which live image each cloned image came from: WebKit loads a cloned blob: image again (about 180ms),
  // so the morph draws the live, already decoded image instead.
  const from = [node, ...node.querySelectorAll("img")];
  [clone, ...clone.querySelectorAll("img")].forEach((img, i) => {
    if (img.tagName !== "IMG" || from[i]?.tagName !== "IMG") return;
    // A clone of a clone keeps the mark of the live image behind it.
    if (from[i].dataset.heroImg !== undefined) {
      img.dataset.heroImg = from[i].dataset.heroImg;
    } else {
      img.dataset.heroImg = String(liveImages.length);
      liveImages.push(from[i]);
    }
  });
  return clone;
}

function radiusOf(node) {
  const style = getComputedStyle(node);
  return [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomRightRadius, style.borderBottomLeftRadius].join(" ");
}

function firstVisible(root, selector) {
  return [...root.querySelectorAll(selector)].find((node) => {
    const r = node.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && node.checkVisibility?.() !== false;
  }) || null;
}

/** One side of the morph: a node (live or a detached clone) and where it and its cover photo are on screen. */
function sideOf(node) {
  const cover = firstVisible(node, COVER);
  const coverIndex = cover ? [...node.querySelectorAll(COVER)].indexOf(cover) : -1;
  return { node, rect: rectOf(node), radius: radiusOf(node), bg: getComputedStyle(node).backgroundColor, cover: cover ? rectOf(cover) : null, coverIndex };
}

function play(run, node, frames, options) {
  const animation = node.animate(frames, { duration: HERO_MS, fill: "both", ...options });
  run.animations.push(animation);
  return animation;
}

/** Puts an imported clone in the clip container at its natural on-screen rect, where it stays. */
function place(clip, clone, natural, extra = {}) {
  clone = stage.doc.importNode(clone, true);
  Object.assign(clone.style, {
    position: "absolute",
    left: `${natural.left}px`,
    top: `${natural.top}px`,
    width: `${natural.width}px`,
    height: `${natural.height}px`,
    maxWidth: "none",
    maxHeight: "none",
    margin: "0",
    transform: "none",
    animation: "none",
    transition: "none",
    ...extra,
  });
  clip.append(clone);
  canvasImages(stage.doc, clone);
  return clone;
}

/** transform that takes a box laid out at `natural` onto `target` (transform-origin 0 0). */
function moveTo(natural, target) {
  const sx = natural.width > 0 ? target.width / natural.width : 1;
  const sy = natural.height > 0 ? target.height / natural.height : 1;
  return `translate(${target.left - natural.left}px, ${target.top - natural.top}px) scale(${sx}, ${sy})`;
}

/** The cover photo as its own clone, cut out of `source` (a cloned picture) and moved by transform only. */
function travelingCover(run, clip, source, from, to, easing) {
  const clone = place(clip, source, from, { zIndex: "42", transformOrigin: "0 0", opacity: "" });
  clone.style.willChange = "transform";
  play(run, clone, [{ transform: "none" }, { transform: moveTo(from, to) }], { easing });
}

/** Fades: card text early, sheet late (and the time-reverse on close), so their titles never show together. */
function playFades(run, cardClone, sheetClone, opening) {
  const cardPoints = opening ? [[0, 1], [0.35, 0], [1, 0]] : [[0, 0], [0.65, 0], [1, 1]];
  const sheetPoints = opening ? [[0, 0], [0.4, 0], [0.85, 1], [1, 1]] : [[0, 1], [0.15, 1], [0.6, 0], [1, 0]];
  // The card's background stays; only its content fades.
  for (const child of cardClone.children) {
    child.style.willChange = "opacity";
    play(run, child, fadeFrames(cardPoints), { easing: "linear" });
  }
  sheetClone.style.willChange = "opacity";
  play(run, sheetClone, fadeFrames(sheetPoints), { easing: "linear" });
}

/** The two full pictures with the cover photo cut out, so it is not drawn twice. Returns the cover's source clone. */
function cutCover(card, sheet, cardClone, sheetClone, opening) {
  const cardCover = card.coverIndex >= 0 ? cardClone.querySelectorAll(COVER)[card.coverIndex] : null;
  const sheetCover = sheet.coverIndex >= 0 ? sheetClone.querySelectorAll(COVER)[sheet.coverIndex] : null;
  if (!(cardCover && sheetCover && card.cover && sheet.cover)) return null;
  const source = cloneOf(opening ? cardCover : sheetCover);
  cardCover.style.opacity = "0";
  sheetCover.style.opacity = "0";
  return source;
}

/** Resets the stage for one morph, animates the clip container and returns it. */
function fillStage(run, card, sheet, easing) {
  const { doc } = stage;
  const root = document.documentElement;
  doc.documentElement.className = root.className;
  doc.documentElement.setAttribute("style", root.getAttribute("style") || "");
  if (document.body.dataset.theme) doc.body.dataset.theme = document.body.dataset.theme;
  const view = { width: window.innerWidth, height: window.innerHeight };
  const from = run.opening ? card : sheet;
  const to = run.opening ? sheet : card;
  const clip = doc.createElement("div");
  Object.assign(clip.style, { position: "fixed", inset: "0", overflow: "hidden", willChange: "clip-path" });
  doc.body.replaceChildren(clip);
  play(run, clip, [{ clipPath: insetOf(from.rect, view, from.radius) }, { clipPath: insetOf(to.rect, view, to.radius) }], { easing });
  return clip;
}

/**
 * Plays the morph. `card` and `sheet` are { node, rect, ... } where node may be a detached clone (close: the sheet is
 * already gone) and rect is where it was on screen. `cover` is the live element the stage replaces meanwhile.
 * Behind everything is a backing in the sheet's colour, so the growing window is never empty while the sheet is
 * still transparent.
 */
function morph({ card, sheet, opening, cover }) {
  if (!(card.rect.width > 0 && sheet.rect.width > 0) || !stage) return;
  const run = { opening, hidden: [], animations: [], timer: 0 };
  active = run;
  document.documentElement.classList.add(HERO_CLASS);
  const easing = opening ? OPEN_EASING : CLOSE_EASING;
  const clip = fillStage(run, card, sheet, easing);

  const cardClone = cloneOf(card.node);
  const sheetClone = cloneOf(sheet.node);
  const coverSource = cutCover(card, sheet, cardClone, sheetClone, opening);
  const backing = stage.doc.createElement("div");
  Object.assign(backing.style, { position: "absolute", inset: "0", background: sheet.bg, zIndex: "1" });
  clip.append(backing);
  const placedSheet = place(clip, sheetClone, sheet.rect, { zIndex: "40" });
  const placedCard = place(clip, cardClone, card.rect, { zIndex: "39" });
  playFades(run, placedCard, placedSheet, opening);
  if (coverSource) travelingCover(run, clip, coverSource, opening ? card.cover : sheet.cover, opening ? sheet.cover : card.cover, easing);

  hide(run, cover);
  setShown(true);
  run.timer = setTimeout(() => {
    if (active === run) abortHero();
  }, GUARD_MS);
  finishWhenReady(run, cover);
}

// A new <img> with decoding="async" paints nothing until its decode ends, even from a cached blob URL. So the live
// photo is decoded before the stage goes, and the first frame after it already shows the photo.
function finishWhenReady(run, cover) {
  const img = cover.querySelector?.("img");
  const decoded = img?.decode ? Promise.race([img.decode().catch(() => {}), new Promise((done) => setTimeout(done, DECODE_CAP_MS))]) : Promise.resolve();
  Promise.all(run.animations.map((animation) => animation.finished)).then(
    () => decoded.then(() => {
      if (active === run) abortHero();
    }),
    () => {},
  );
}

/** Opens with a hero from the card of this event. The update always runs. */
export function openHero(kind, id, update) {
  const card = findCard(kind, id);
  if (!readyStage() || !canHero({ reduced: reduced(), card }) || typeof card.animate !== "function") {
    update();
    return;
  }
  liveImages.length = 0; // the clones of the last morph are gone
  // Measure before the render: the open sheet collapses the page scroll under it.
  const cardSide = sideOf(card);
  cardSide.node = cloneOf(card); // cover rect already measured on the live card
  update();
  const sheet = sheetPanel();
  if (!sheet) return;
  try {
    morph({ card: cardSide, sheet: sideOf(sheet), opening: true, cover: sheet });
  } catch {
    abortHero();
  }
}

/** The card a close can shrink into, or null. `scrollY` is where the page returns to once the sheet is gone. */
export function closeHeroCard(detail, scrollY) {
  if (!detail || !stage) return null;
  const card = findCard(detail.kind, detail.id, scrollY);
  return canHero({ reduced: reduced(), card }) ? card : null;
}

/** Closes with a hero. The sheet is cloned and measured before `update` removes it, the card is found after. */
export function closeHero(detail, update) {
  liveImages.length = 0; // the clones of the last morph are gone
  const sheet = sheetPanel();
  const sheetSide = sheet ? sideOf(sheet) : null;
  if (sheetSide) sheetSide.node = cloneOf(sheet); // cover rect already measured on the live sheet
  update();
  if (!sheetSide) return;
  const card = findCard(detail.kind, detail.id);
  if (!card) return;
  try {
    morph({ card: sideOf(card), sheet: sheetSide, opening: false, cover: card });
  } catch {
    abortHero();
  }
}
