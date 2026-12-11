import type { EventKind } from "../db.js";
import { createImageStore, type ImageStore } from "../app-kit/images.ts";

/** The client sends about 400 KB at most. A little headroom, nothing more. */
export const EVENT_PHOTO_MAX_BYTES = 600 * 1024;

/** The file name prefix: an event's kind, "chat" for a chat photo (named by message id), or "moment" for a Taco moment photo (named by photo id). */
export type PhotoPrefix = EventKind | "chat" | "moment";

/** One kit image store per directory and prefix, so the files stay `<prefix>-<id>.<ext>` where they always were. */
const stores = new Map<string, ImageStore>();

function storeFor(dir: string, prefix: PhotoPrefix): ImageStore {
  const key = `${prefix}\0${dir}`;
  let store = stores.get(key);
  if (!store) {
    store = createImageStore({ dir, prefix });
    stores.set(key, store);
  }
  return store;
}

/** Temp file, then rename, so a reader never sees half a photo. The other formats are removed after. */
export async function writeEventPhoto(dir: string, kind: PhotoPrefix, id: string, data: Buffer): Promise<void> {
  await storeFor(dir, kind).write(id, data);
}

export async function removeEventPhoto(dir: string, kind: PhotoPrefix, id: string): Promise<void> {
  await storeFor(dir, kind).remove(id);
}

export async function readEventPhoto(dir: string, kind: PhotoPrefix, id: string): Promise<{ data: Buffer; mime: string } | null> {
  return storeFor(dir, kind).read(id);
}

/** Deletes files whose event is gone or has no photo any more. Returns how many it removed. Never throws. A file under 30 s old may belong to an upload whose revision is not saved yet, so the sweep leaves it. */
export async function sweepEventPhotos(dir: string, keep: Record<EventKind, Set<string>>, now = Date.now()): Promise<number> {
  const social = await storeFor(dir, "social").sweep(() => keep.social, { now });
  const plan = await storeFor(dir, "plan").sweep(() => keep.plan, { now });
  return social + plan;
}

/**
 * Deletes chat photo files whose message is gone or deleted. The directory is listed before `liveIds`
 * is read, so a photo saved in between is never swept (its row is inserted before its file is written).
 */
export function sweepChatPhotos(dir: string, liveIds: () => Set<string>): Promise<number> {
  return storeFor(dir, "chat").sweep(liveIds, { graceMs: 0 });
}

/** Deletes Taco moment photo files whose row is gone. Same rule as chat photos. */
export function sweepMomentPhotos(dir: string, liveIds: () => Set<string>): Promise<number> {
  return storeFor(dir, "moment").sweep(liveIds, { graceMs: 0 });
}
