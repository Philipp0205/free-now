// Image checks and a small file store. node: only.
// Bodies are read with readBody from ./http.ts (size limit, 413); this file only looks at the bytes.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export type ImageKind = { ext: ".jpg" | ".png" | ".webp"; mime: "image/jpeg" | "image/png" | "image/webp" };

const JPEG: ImageKind = { ext: ".jpg", mime: "image/jpeg" };
const PNG: ImageKind = { ext: ".png", mime: "image/png" };
const WEBP: ImageKind = { ext: ".webp", mime: "image/webp" };
const KINDS = [JPEG, PNG, WEBP];
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const PREFIX_RE = /^[A-Za-z0-9_-]+$/;

function ascii(bytes: Uint8Array, from: number, to: number): string {
  return String.fromCharCode(...bytes.subarray(from, to));
}

/** By magic bytes only: JPEG, PNG or RIFF....WEBP. SVG, GIF and anything else is not an image we keep. */
export function sniffImage(bytes: Uint8Array): ImageKind | null {
  if (!bytes) return null;
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return JPEG;
  if (bytes.length >= 8 && PNG_MAGIC.every((byte, index) => bytes[index] === byte)) return PNG;
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 12) === "WEBP") return WEBP;
  return null;
}

export type ImageStoreOptions = {
  /** Directory the files live in. Created on the first write. */
  dir: string;
  /** File name prefix: letters, digits, `_`, `-`. Default "img". Use prefixes that do not start with each other. */
  prefix?: string;
};

export type SweepOptions = {
  /** Files younger than this are left alone. Default 30 seconds. */
  graceMs?: number;
  /** The clock in ms. Default `Date.now()`. */
  now?: number;
};

export type ImageStore = {
  write(id: string, bytes: Uint8Array): Promise<{ ext: ImageKind["ext"]; mime: ImageKind["mime"] }>;
  read(id: string): Promise<{ data: Buffer; mime: string } | null>;
  remove(id: string): Promise<void>;
  sweep(liveIds: () => Set<string>, options?: SweepOptions): Promise<number>;
};

export function createImageStore(options: ImageStoreOptions): ImageStore {
  if (!options || typeof options.dir !== "string" || !options.dir) throw new TypeError("createImageStore: dir is required");
  const dir = options.dir;
  const prefix = options.prefix ?? "img";
  if (!PREFIX_RE.test(prefix)) throw new TypeError("createImageStore: prefix may hold letters, digits, _ and - only");
  const fileRe = new RegExp(`^${prefix}-([A-Za-z0-9_-]{1,64})\\.(jpg|png|webp)$`);

  function checkId(id: string): void {
    if (typeof id !== "string" || !ID_RE.test(id)) throw new Error("invalid image id");
  }
  function fileFor(id: string, kind: ImageKind): string {
    return path.join(dir, `${prefix}-${id}${kind.ext}`);
  }

  return {
    async write(id, bytes) {
      checkId(id);
      const kind = sniffImage(bytes);
      if (!kind) throw new Error("not a JPEG, PNG or WebP");
      await fs.promises.mkdir(dir, { recursive: true });
      // Temp file, then rename, so a reader never sees half an image.
      const temp = path.join(dir, `.${prefix}-${id}.${crypto.randomBytes(6).toString("hex")}.tmp`);
      await fs.promises.writeFile(temp, bytes);
      try {
        await fs.promises.rename(temp, fileFor(id, kind));
      } catch (error) {
        await fs.promises.rm(temp, { force: true });
        throw error;
      }
      for (const other of KINDS) if (other !== kind) await fs.promises.rm(fileFor(id, other), { force: true });
      return { ext: kind.ext, mime: kind.mime };
    },

    async read(id) {
      checkId(id);
      for (const kind of KINDS) {
        try {
          return { data: await fs.promises.readFile(fileFor(id, kind)), mime: kind.mime };
        } catch {
          /* try the next format */
        }
      }
      return null;
    },

    async remove(id) {
      checkId(id);
      for (const kind of KINDS) await fs.promises.rm(fileFor(id, kind), { force: true });
    },

    async sweep(liveIds, sweepOptions = {}) {
      const graceMs = sweepOptions.graceMs ?? 30_000;
      const now = sweepOptions.now ?? Date.now();
      try {
        // List first, then ask for the live ids: an image saved in between is not in the list.
        const names = await fs.promises.readdir(dir);
        const live = liveIds();
        let removed = 0;
        for (const name of names) {
          const match = fileRe.exec(name);
          if (!match || live.has(match[1])) continue;
          try {
            const file = path.join(dir, name);
            if (now - (await fs.promises.stat(file)).mtimeMs < graceMs) continue;
            await fs.promises.rm(file, { force: true });
            removed += 1;
          } catch {
            /* the next sweep tries again */
          }
        }
        return removed;
      } catch {
        return 0;
      }
    },
  };
}
