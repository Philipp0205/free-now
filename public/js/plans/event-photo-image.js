import { PHOTO_COPY } from "./event-photo-copy.js";

/** Long edge of a stored cover photo, and the byte budget the server expects (it accepts up to 600 KB). */
const PHOTO_EDGE = 1600;
const PHOTO_MAX_BYTES = 400 * 1024;

/** A picked photo as a WebP or JPEG blob: long edge at most 1600 px, at most 400 KB. Throws a friendly Error (kit: AppKit.photo.shrink). */
export function compressPhoto(file) {
  return window.AppKit.photo.shrink(file, {
    maxEdge: PHOTO_EDGE,
    maxBytes: PHOTO_MAX_BYTES,
    types: ["image/webp", "image/jpeg"],
    messages: { unreadable: PHOTO_COPY.unreadable, heic: PHOTO_COPY.heic, tooBig: PHOTO_COPY.tooBig },
  });
}

/** A small JPEG copy of a photo blob for cards: long edge at most 480 px. Throws when it cannot be decoded. */
export function thumbPhoto(blob) {
  return window.AppKit.photo.shrink(blob, { maxEdge: 480, maxBytes: 200 * 1024, types: ["image/jpeg"] });
}
