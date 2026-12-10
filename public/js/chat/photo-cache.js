import { signal } from "@preact/signals";
import { state } from "../state.js";

/**
 * Chat photos need the Bearer token, so <img src> cannot fetch them. The kit's imageCache holds the blob URLs
 * (promise based, no limit so a URL on screen is never revoked). Each message also gets one signal for the repaint:
 * undefined while loading, a blob URL when ready, null when the server has no picture for it.
 */
const cache = window.AppKit.imageCache({ fetch: fetchPhoto, max: Infinity });
const photos = new Map();

/** The photo's blob, or null when the server has none. Network errors reject, and the kit then asks again next time. */
async function fetchPhoto(id) {
  const response = await fetch(`/api/messages/${encodeURIComponent(id)}/photo`, {
    headers: state.token ? { authorization: `Bearer ${state.token}` } : {},
  });
  return response.ok ? response.blob() : null;
}

/** The signal for a photo message. The first call starts the fetch; later calls reuse it. */
export function chatPhotoSignal(id) {
  let sig = photos.get(id);
  if (!sig) {
    sig = signal(undefined);
    photos.set(id, sig);
    void cache.get(id).then((url) => settle(id, sig, url));
  }
  return sig;
}

/** A load ended. A null the cache did not keep (offline) leaves the signal loading and forgets it, so the next paint asks again. */
function settle(id, sig, url) {
  if (photos.get(id) !== sig) return;
  if (url === null && cache.peek(id) === undefined) photos.delete(id);
  else sig.value = url;
}

/** Gives every blob URL back. Called when the chat screen is dropped and on sign-out. */
export function forgetChatPhotos() {
  cache.clear();
  photos.clear();
}
