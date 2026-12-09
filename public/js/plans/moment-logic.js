import { state } from "../state.js";
import { MOMENT_COPY } from "./moment-copy.js";

/** Blob URLs for Taco moment photos, by photo id. A photo never changes, so an id is cached for good. A string is ready, a Promise is loading. */
const photoUrls = new Map();

/** True while the group photo is still wanted: the moment has fired and nobody has posted yet. */
export function momentIsOpen(item) {
  return item?.moment?.state === "open" && item.moment.canSnap === true;
}

/** What the sheet shows: "open" (banner, snappers only), "done" (the photos), "missed" (a muted marker) or "" for nothing. */
export function momentPart(item) {
  const part = item?.moment?.state;
  if (part === "open") return momentIsOpen(item) ? "open" : "";
  return part === "done" || part === "missed" ? part : "";
}

/** Extras are welcome while the event is on, once the first photo is in, for people who are In. */
export function canAddAnother(item, over) {
  return item?.moment?.state === "done" && item.moment.canSnap === true && !over;
}

function photoPath(planId, photoId) {
  return `/api/plans/${encodeURIComponent(planId)}/moment/photos/${encodeURIComponent(photoId)}`;
}

/** Photos need the Bearer token, so <img src> cannot fetch them. Fetch once, keep a blob URL. Resolves to null on failure. */
export function loadMomentPhoto(planId, photoId) {
  if (photoUrls.has(photoId)) return Promise.resolve(photoUrls.get(photoId));
  const job = fetch(photoPath(planId, photoId), { headers: { authorization: `Bearer ${state.token}` } })
    .then((response) => (response.ok ? response.blob() : null))
    .then((blob) => {
      const url = blob && blob.size ? URL.createObjectURL(blob) : null;
      if (url) photoUrls.set(photoId, url);
      else photoUrls.delete(photoId);
      return url;
    })
    .catch(() => {
      photoUrls.delete(photoId);
      return null;
    });
  photoUrls.set(photoId, job);
  return job;
}

/** The blob URL when it is ready now, else "". */
export function cachedMomentPhoto(photoId) {
  const value = photoUrls.get(photoId);
  return typeof value === "string" ? value : "";
}

/** Sends a compressed photo. Returns "" on success or a message to show. */
export async function uploadMomentPhoto(planId, blob) {
  try {
    const response = await fetch(`/api/plans/${encodeURIComponent(planId)}/moment/photos`, {
      method: "POST",
      headers: { authorization: `Bearer ${state.token}`, "content-type": blob.type },
      body: blob,
    });
    return response.ok ? "" : MOMENT_COPY.failed;
  } catch {
    return MOMENT_COPY.failed;
  }
}

/** Sign-out: give every blob URL back. */
export function forgetMomentPhotos() {
  for (const value of photoUrls.values()) if (typeof value === "string") URL.revokeObjectURL(value);
  photoUrls.clear();
}
