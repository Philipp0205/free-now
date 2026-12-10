/*
 * Hero morph for the event details sheet: tapping a card grows it into the sheet, closing shrinks the sheet back.
 * It is a FLIP made of inert clones on a fixed layer with pointer-events: none, animated with the Web Animations API.
 * The browser's view transitions are not used on purpose: while one runs, the browser swallows taps and drags
 * (about 300ms), and WebKit drew ghosted frames. Clones never take input, so a tap during the morph lands normally.
 * The clones sit in a window that grows from the card's rect to the sheet's rect and clips them, so nothing is
 * stretched. The picture we start from fades out over the one we end at, and the cover photo travels on its own.
 * Without a card on screen, or under reduced motion, nothing is cloned and the caller does what it always did.
 */

export const HERO_CLASS = "event-hero";
export const HERO_LAYER_CLASS = "event-hero-layer";
const HERO_MS = 300;
const OPEN_EASING = "cubic-bezier(.4, 0, .2, 1)";
const CLOSE_EASING = "cubic-bezier(.4, 0, .2, 1)";

const frames = new WeakMap();

/** The running morph: { opening, layer, hidden, animations, timer }. Null when idle. */
let active = null;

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

function unhide(run) {
  run.hidden.forEach(([node, value]) => {
    node.style.opacity = value;
  });
  run.hidden = [];
}

/** Ends the running morph: removes the layer and shows what it covered. */
export function abortHero() {
  if (!active) return;
  const run = active;
  active = null;
  clearTimeout(run.timer);
  frameAnimations(run.layer).forEach((animation) => animation.cancel());
  run.animations.forEach((animation) => animation.cancel());
  run.layer.remove();
  unhide(run);
  if (!active) document.documentElement.classList.remove(HERO_CLASS);
}

// The live element is covered by the clones. Opacity 0, not visibility hidden: it still takes taps.
function hide(run, node) {
  if (!node) return;
  run.hidden.push([node, node.style.opacity]);
  node.style.opacity = "0";
}

/** An inert copy of `node` without ids, so labels and focus never point into the layer. */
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

/** Live images behind the data-hero-img marks on clones. Marks survive importNode into the iframe. */
const liveImages = [];

function layer() {
  const node = document.createElement("div");
  node.className = HERO_LAYER_CLASS;
  node.setAttribute("aria-hidden", "true");
  Object.assign(node.style, { position: "fixed", inset: "0", overflow: "hidden", pointerEvents: "none", zIndex: "2000" });
  // The clones live in an iframe: a separate document, so querySelector and test locators never find a second
  // .sheet-full or card. It takes no input.
  const frame = document.createElement("iframe");
  frame.tabIndex = -1;
  frame.setAttribute("aria-hidden", "true");
  Object.assign(frame.style, { position: "absolute", inset: "0", width: "100%", height: "100%", border: "0", pointerEvents: "none", background: "transparent" });
  node.append(frame);
  document.body.append(node);
  const doc = frame.contentDocument;
  doc.documentElement.className = document.documentElement.className;
  doc.documentElement.setAttribute("style", document.documentElement.getAttribute("style") || "");
  if (document.body.dataset.theme) doc.body.dataset.theme = document.body.dataset.theme;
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
  frames.set(node, frame);
  return node;
}

function frameDocument(node) {
  return frames.get(node).contentDocument;
}

function frameAnimations(node) {
  const doc = frames.get(node)?.contentDocument;
  return doc ? doc.getAnimations() : [];
}

/** One side of the morph: a node (live or a detached clone) and where it and its cover photo are on screen. */
function sideOf(node) {
  const cover = firstVisible(node, COVER);
  const coverIndex = cover ? [...node.querySelectorAll(COVER)].indexOf(cover) : -1;
  return { node, rect: rectOf(node), radius: radiusOf(node), cover: cover ? rectOf(cover) : null, coverIndex };
}

function play(run, node, frames, options) {
  const animation = node.animate(frames, { duration: HERO_MS, fill: "both", ...options });
  run.animations.push(animation);
  return animation;
}

function round(value, digits = 2) {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

function px(value) {
  return `${round(value)}px`;
}

/**
 * One layer of the morph inside the window: a clone at its natural size. The layer is placed relative to the window,
 * and both are animated so the layer stays put on screen while the window grows or shrinks and clips it.
 */
function layerIn(owner, win, clone, natural, from, to) {
  clone = owner.importNode(clone, true);
  Object.assign(clone.style, {
    position: "absolute",
    left: "0",
    top: "0",
    width: px(natural.width),
    height: px(natural.height),
    maxWidth: "none",
    maxHeight: "none",
    margin: "0",
    transform: "none",
    animation: "none",
    transition: "none",
  });
  win.append(clone);
  canvasImages(owner, clone);
  const at = (w) => ({ left: px(natural.left - w.left), top: px(natural.top - w.top) });
  return { node: clone, frames: [at(from), at(to)] };
}

/** A shared part (cover photo) cut out of a clone: its own small clone that travels from where it is in the card to where it is in the sheet. */
function sharedPart(owner, win, source, natural, from, to, winFrom, winTo) {
  let clone = cloneOf(source);
  clone.style.opacity = "";
  Object.assign(clone.style, { position: "absolute", margin: "0", transform: "none", animation: "none", transition: "none", transformOrigin: "0 0" });
  win.append(owner.importNode(clone, true));
  const placed = win.lastElementChild;
  canvasImages(owner, placed);
  clone = placed;
  const scale = (target) => `scale(${round(natural.width > 0 ? target.width / natural.width : 1, 4)}, ${round(natural.height > 0 ? target.height / natural.height : 1, 4)})`;
  const at = (target, w) => ({ left: px(target.left - w.left), top: px(target.top - w.top), width: px(natural.width), height: px(natural.height), transform: scale(target) });
  return { node: clone, frames: [at(from, winFrom), at(to, winTo)] };
}

function radiusOf(node) {
  const style = getComputedStyle(node);
  return [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomRightRadius, style.borderBottomLeftRadius].join(" ");
}

function winFrames(from, to, radiusFrom, radiusTo) {
  const box = (r) => ({ left: px(r.left), top: px(r.top), width: px(r.width), height: px(r.height) });
  return [{ ...box(from), borderRadius: radiusFrom }, { ...box(to), borderRadius: radiusTo }];
}

const COVER = ".event-photo";

function firstVisible(root, selector) {
  return [...root.querySelectorAll(selector)].find((node) => {
    const r = node.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && node.checkVisibility?.() !== false;
  }) || null;
}

/**
 * Plays the morph. `card` and `sheet` are { node, rect } where node may be a detached clone (close: the sheet is
 * already gone) and rect is where it was on screen. `cover` is the live element the layer replaces meanwhile.
 *
 * A window (overflow hidden) grows from the card's rect to the sheet's rect. Inside it the card clone and the sheet
 * clone stay at their natural size and place on screen, so nothing is stretched; the window clips them. The sheet
 * clone sits underneath at full opacity and the card clone fades out over it. The cover photo is a separate clone
 * that travels from its place in the card to its place in the sheet.
 */
function morph({ card, sheet, opening, cover }) {
  if (!(card.rect.width > 0 && sheet.rect.width > 0)) return;
  const run = { opening, layer: layer(), hidden: [], animations: [], timer: 0 };
  active = run;
  document.documentElement.classList.add(HERO_CLASS);
  const easing = opening ? OPEN_EASING : CLOSE_EASING;
  const from = opening ? card.rect : sheet.rect;
  const to = opening ? sheet.rect : card.rect;
  const owner = frameDocument(run.layer);

  const win = owner.createElement("div");
  Object.assign(win.style, { position: "fixed", overflow: "hidden" });
  owner.body.append(win);
  play(run, win, winFrames(from, to, opening ? card.radius : sheet.radius, opening ? sheet.radius : card.radius), { easing });

  const cardClone = cloneOf(card.node);
  const sheetClone = cloneOf(sheet.node);
  // The cover photo travels on its own; hide it in the two full pictures so it is not drawn twice.
  // The clones are detached, so their rects are empty: match by index with the live element the cover was measured on.
  const cardCover = card.coverIndex >= 0 ? cardClone.querySelectorAll(COVER)[card.coverIndex] : null;
  const sheetCover = sheet.coverIndex >= 0 ? sheetClone.querySelectorAll(COVER)[sheet.coverIndex] : null;
  let shared = null;
  if (cardCover && sheetCover && card.cover && sheet.cover) {
    cardCover.style.opacity = "0";
    sheetCover.style.opacity = "0";
    shared = opening
      ? { source: cardCover, natural: card.cover, from: card.cover, to: sheet.cover }
      : { source: sheetCover, natural: sheet.cover, from: sheet.cover, to: card.cover };
  }

  const sheetLayer = layerIn(owner, win, sheetClone, sheet.rect, from, to);
  const cardLayer = layerIn(owner, win, cardClone, card.rect, from, to);
  // The sheet clone has its own z-index (31), so stack explicitly: the picture we start from goes on top and fades out.
  sheetLayer.node.style.zIndex = opening ? "40" : "41";
  cardLayer.node.style.zIndex = opening ? "41" : "40";
  for (const part of [sheetLayer, cardLayer]) play(run, part.node, part.frames, { easing });

  // Open: the card picture fades out early so the sheet's own content shows while the window is still growing.
  // Close: the sheet picture fades out early into the card.
  const leaving = opening ? cardLayer : sheetLayer;
  play(run, leaving.node, [{ opacity: 1, offset: 0 }, { opacity: 1, offset: 0.55 }, { opacity: 0, offset: 0.9 }, { opacity: 0, offset: 1 }], { easing: "linear" });

  if (shared) {
    const part = sharedPart(owner, win, shared.source, shared.natural, shared.from, shared.to, from, to);
    part.node.style.zIndex = "42";
    play(run, part.node, part.frames, { easing });
  }

  hide(run, cover);
  run.timer = setTimeout(() => {
    if (active === run) abortHero();
  }, HERO_MS + 250);
  Promise.all(run.animations.map((animation) => animation.finished)).then(
    () => {
      // WebKit paints the live cover photo a frame or two after the layer goes, which flashed an empty photo box.
      // Keep the finished layer (it shows the same picture) until the live photo is decoded and painted.
      const img = cover.querySelector?.("img");
      const decoded = img && !img.complete ? img.decode().catch(() => {}) : Promise.resolve();
      decoded.then(() => requestAnimationFrame(() => requestAnimationFrame(() => {
        if (active === run) abortHero();
      })));
    },
    () => {},
  );
}

/** Opens with a hero from the card of this event. The update always runs. */
export function openHero(kind, id, update) {
  const card = findCard(kind, id);
  if (!canHero({ reduced: reduced(), card }) || typeof card.animate !== "function") {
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
  if (!detail) return null;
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
