import { el } from "../lib.js";
import { render } from "../render.js";
import { refresh } from "../session.js";
import { compressPhoto } from "./event-photo-image.js";
import { openLightbox } from "./event-photo-ui.js";
import { MOMENT_COPY } from "./moment-copy.js";
import { cachedMomentPhoto, canAddAnother, loadMomentPhoto, momentIsOpen, momentPart, uploadMomentPhoto } from "./moment-logic.js";

let inputNode = null;
/** What the snap button is doing for one plan: "" idle, else the step. Survives re-renders. */
let job = { id: "", step: "", error: "" };

/** One hidden camera input outside #app, so a re-render while it is open does not lose the change event. */
function camera() {
  if (inputNode) return inputNode;
  inputNode = el("input", { type: "file", accept: "image/*", capture: "environment", id: "moment-file", class: "visually-hidden", tabindex: "-1", "aria-hidden": "true" });
  inputNode.addEventListener("change", () => {
    const file = inputNode.files?.[0];
    inputNode.value = "";
    if (file && inputNode.planItem) void onPicked(inputNode.planItem, file);
  });
  document.body.append(inputNode);
  return inputNode;
}

/** Compresses, uploads, then refreshes so the banner turns into the photo. Shows the step and any error on the button. */
async function onPicked(item, file) {
  const mine = { id: item.id, step: MOMENT_COPY.preparing, error: "" };
  job = mine;
  render();
  try {
    const blob = await compressPhoto(file);
    mine.step = MOMENT_COPY.uploading;
    render();
    mine.error = await uploadMomentPhoto(item.id, blob);
  } catch (error) {
    mine.error = error?.message || MOMENT_COPY.failed;
  }
  mine.step = "";
  if (!mine.error) await refresh().catch(() => {});
  render();
}

function snapButton(item, text, className, id) {
  const mine = job.id === item.id ? job : { step: "", error: "" };
  return el("button", {
    class: className, type: "button", id, text: mine.step || text, disabled: Boolean(mine.step),
    onclick: () => {
      const input = camera();
      input.planItem = item;
      input.click();
    },
  });
}

function errorLine(item) {
  return job.id === item.id && job.error ? el("p", { class: "time-error", role: "alert", text: job.error }) : null;
}

/** An <img> for one moment photo. A cached blob URL is set at once, else it loads. */
function photoImage(item, photo) {
  const alt = MOMENT_COPY.alt(photo.userName);
  const img = el("img", { alt, decoding: "async", draggable: "false" });
  const cached = cachedMomentPhoto(photo.id);
  if (cached) img.src = cached;
  else void loadMomentPhoto(item.id, photo.id).then((url) => { if (url) img.src = url; });
  return img;
}

function photoButton(item, photo, className) {
  const img = photoImage(item, photo);
  const button = el("button", { class: className, type: "button", "aria-label": MOMENT_COPY.open, "data-moment-photo": photo.id }, [img]);
  button.addEventListener("click", () => { if (img.src) openLightbox(img.src, img.alt); });
  return button;
}

function banner(item) {
  return el("div", { class: "moment-banner", role: "status" }, [
    el("p", { class: "moment-banner-text", text: MOMENT_COPY.banner }),
    snapButton(item, MOMENT_COPY.snap, "btn moment-snap", "moment-snap"),
    errorLine(item),
  ]);
}

function photos(item, over) {
  const [first, ...extra] = item.moment.photos;
  return el("div", { class: "moment-photos" }, [
    el("h3", { class: "members-title", text: MOMENT_COPY.title }),
    first ? photoButton(item, first, "event-photo detail-photo moment-big") : null,
    extra.length ? el("div", { class: "moment-thumbs" }, extra.map((photo) => photoButton(item, photo, "moment-thumb"))) : null,
    canAddAnother(item, over) ? snapButton(item, MOMENT_COPY.another, "btn secondary moment-another", "moment-another") : null,
    errorLine(item),
  ]);
}

/** The Taco moment part of the event sheet. Null when there is nothing to show (no moment, or not yet). */
export function momentBlock(item, over) {
  const part = momentPart(item);
  if (part === "open") return banner(item);
  if (part === "done") return photos(item, over);
  if (part === "missed") return el("p", { class: "moment-missed", text: MOMENT_COPY.missed });
  return null;
}

/** A small chip for a card or a row while the moment is open. The card is already the button that opens the sheet. */
export function momentChip(item) {
  return momentIsOpen(item) ? el("span", { class: "moment-chip", "data-moment-chip": item.id, text: MOMENT_COPY.chip }) : null;
}
