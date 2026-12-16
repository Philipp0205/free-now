import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";
import zlib from "node:zlib";

import { builtPrecache, readBuilt } from "./built.js";

const SOURCE = fs.readFileSync(new URL("../sw/sw.js", import.meta.url), "utf8");
const APP = fs.readFileSync(new URL("../public/js/app.js", import.meta.url), "utf8");
/** The worker source is a module. The sandbox runs it as a script, with the Workbox imports stubbed. */
const SCRIPT = SOURCE.replace(/^import [^;]+;\n/m, "");

type Reply = number | Error;

/** Runs sw/sw.js in a sandbox. fetch answers from `replies` in order; setTimeout fires at once and records the delay. */
function loadWorker(options: { replies?: Reply[]; show?: () => Promise<void>; dropShows?: number; cacheKeys?: string[]; sound?: Buffer; getThrows?: boolean; badgeThrows?: boolean; windows?: Array<{ url: string; postMessage?: (msg: unknown) => void; navigate?: (url: string) => void; focus: () => Promise<unknown> }> } = {}) {
  const tray: FakeNote[] = [];
  let dropShows = options.dropShows ?? 0;
  const badges: Array<number | string> = [];
  const shownOptions: unknown[] = [];
  const opened: string[] = [];
  const replies = [...(options.replies ?? [])];
  const fetches: Array<{ url: string; body: string }> = [];
  const puts: string[] = [];
  const delays: number[] = [];
  const handlers: Record<string, (event: unknown) => void> = {};
  const order: string[] = [];
  const precached: unknown[] = [];
  const deleted: string[] = [];
  const sandbox: Record<string, unknown> = {
    URL,
    Response,
    console,
    precache: (entries: unknown) => { precached.push(entries); },
    cleanupOutdatedCaches: () => {},
    matchPrecache: async () => undefined,
    setTimeout: (fn: () => void, ms: number) => {
      delays.push(ms);
      queueMicrotask(fn);
      return 0;
    },
    fetch: async (url: string, init: { body: string }) => {
      fetches.push({ url, body: init?.body });
      if (options.sound) return new Response(options.sound, { status: 200, headers: { "content-type": "audio/mp4" } });
      order.push("ack");
      const next = replies.shift() ?? 204;
      if (next instanceof Error) throw next;
      return { status: next };
    },
    caches: {
      open: async () => ({ match: async () => undefined, put: async (url: string) => { puts.push(url); } }),
      keys: async () => options.cacheKeys ?? [],
      delete: async (key: string) => { deleted.push(key); return true; },
    },
    self: {
      __WB_MANIFEST: [],
      location: { origin: "https://hangry.test" },
      addEventListener: (type: string, fn: (event: unknown) => void) => { handlers[type] = fn; },
      skipWaiting: () => {},
      clients: {
        claim: () => {},
        matchAll: async () => options.windows ?? [],
        openWindow: async (url: string) => { opened.push(url); },
      },
      registration: {
        showNotification: async (title: string, opts: { tag?: string; body?: string; data?: { url?: string } }) => {
          await (options.show ?? (async () => {}))();
          if (dropShows > 0) dropShows--;
          else {
            const note: FakeNote = {
              title,
              tag: opts.tag ?? "",
              body: opts.body,
              data: opts.data ?? {},
              closed: false,
              close: () => { note.closed = true; tray.splice(tray.indexOf(note), 1); },
            };
            tray.push(note);
          }
          shownOptions.push(opts);
          order.push("shown");
        },
        getNotifications: async (filter?: { tag?: string }) => {
          if (options.getThrows) throw new Error("not supported");
          return tray.filter((note) => !filter?.tag || note.tag === filter.tag);
        },
      },
      navigator: {
        setAppBadge: async (count: number) => {
          if (options.badgeThrows) throw new Error("no badge");
          badges.push(count);
        },
        clearAppBadge: async () => {
          if (options.badgeThrows) throw new Error("no badge");
          badges.push("clear");
        },
      },
    },
  };
  sandbox.importScripts = (path: string) => {
    vm.runInContext(fs.readFileSync(new URL(`../public${path}`, import.meta.url), "utf8"), sandbox);
  };
  // The kit's push worker reaches fetch and setTimeout through self.
  const scope = sandbox.self as Record<string, unknown>;
  scope.fetch = sandbox.fetch;
  scope.setTimeout = sandbox.setTimeout;
  vm.createContext(sandbox);
  vm.runInContext(SCRIPT, sandbox);
  async function push(data: Record<string, string>): Promise<{ settled: Promise<unknown> }> {
    let settled: Promise<unknown> = Promise.resolve();
    handlers.push({ data: { json: () => data }, waitUntil: (promise: Promise<unknown>) => { settled = promise; } });
    return { settled };
  }
  return { push, fetches, puts, delays, order, handlers, precached, deleted, opened, tray, badges, shownOptions };
}

type FakeNote = { title?: string; body?: string; tag: string; data: { url?: string }; closed: boolean; close: () => void };

/** A delivered notification stub. close() removes it from the tray unless it throws. */
function fakeNote(tray: FakeNote[], tag: string, url: string, throws = false): FakeNote {
  const note: FakeNote = {
    tag,
    data: { url },
    closed: false,
    close: () => {
      if (throws) throw new Error("close failed");
      note.closed = true;
      tray.splice(tray.indexOf(note), 1);
    },
  };
  tray.push(note);
  return note;
}


/** Sends a GET through the worker's fetch handler. Returns the response it answered with, or null when it let the request pass. */
async function ask(worker: ReturnType<typeof loadWorker>, path: string, range?: string): Promise<Response | null> {
  let answer: Promise<Response> | null = null;
  const headers = new Map(range ? [["range", range]] : []);
  worker.handlers.fetch({
    request: { url: `https://hangry.test${path}`, method: "GET", headers: { has: (name: string) => headers.has(name), get: (name: string) => headers.get(name) ?? null } },
    respondWith: (promise: Promise<Response>) => { answer = promise; },
  });
  return answer;
}

test("a Range request for a sound is answered from the whole file as a 206 slice, and no slice is cached", async () => {
  const bytes = Buffer.from("0123456789");
  const worker = loadWorker({ sound: bytes });
  const slice = (await ask(worker, "/sounds/lizard.m4a", "bytes=0-1"))!;
  assert.equal(slice.status, 206);
  assert.equal(slice.headers.get("content-range"), "bytes 0-1/10");
  assert.equal(slice.headers.get("accept-ranges"), "bytes");
  assert.equal(slice.headers.get("content-length"), "2");
  assert.equal(Buffer.from(await slice.arrayBuffer()).toString(), "01");
  assert.equal(worker.fetches[0].url, "https://hangry.test/sounds/lizard.m4a");
  assert.deepEqual(worker.puts, ["https://hangry.test/sounds/lizard.m4a"], "only the whole file is cached");

  const tail = (await ask(loadWorker({ sound: bytes }), "/sounds/lizard.m4a", "bytes=-3"))!;
  assert.equal(tail.headers.get("content-range"), "bytes 7-9/10");
  const past = (await ask(loadWorker({ sound: bytes }), "/sounds/lizard.m4a", "bytes=10-"))!;
  assert.equal(past.status, 416);
});

test("a Range request for tiles or anything else still goes to the network untouched", async () => {
  const worker = loadWorker({ sound: Buffer.from("x") });
  assert.equal(await ask(worker, "/tiles/map.pmtiles", "bytes=0-1"), null);
  assert.equal(await ask(worker, "/js/app.js", "bytes=0-1"), null);
});


/** Pushes one row id through the worker and returns how its ack ended, how many tries it took and the waits between them. */
async function ackRun(replies: Reply[]) {
  const worker = loadWorker({ replies });
  const { settled } = await worker.push({ title: "Alex is free", id: "row-1" });
  return { result: await settled, calls: worker.fetches.length, waits: worker.delays };
}

test("a push is shown again when the tray did not keep it, and once when it did", async () => {
  const lost = loadWorker({ dropShows: 1 });
  await (await lost.push({ title: "Alex is free", id: "row-1", tag: "free-alex" })).settled;
  assert.equal(lost.shownOptions.length, 2);
  assert.equal(lost.tray.length, 1);

  const kept = loadWorker();
  await (await kept.push({ title: "Alex is free", id: "row-2", tag: "free-alex" })).settled;
  assert.equal(kept.shownOptions.length, 1);
  assert.equal(kept.tray.length, 1);
});

test("an ack retries after a 500 and then succeeds", async () => {
  assert.deepEqual(await ackRun([500, 204]), { result: "ok", calls: 2, waits: [1000] });
});

test("an ack retries after a network error", async () => {
  const offline = () => new TypeError("Failed to fetch");
  assert.deepEqual(await ackRun([offline(), offline(), 204]), { result: "ok", calls: 3, waits: [1000, 3000] });
});

test("an ack stops on a 4xx", async () => {
  for (const status of [400, 429]) {
    assert.deepEqual(await ackRun([status, 204]), { result: "rejected", calls: 1, waits: [] });
  }
});

test("an ack gives up after the last backoff", async () => {
  assert.deepEqual(await ackRun([500, 503, new TypeError("offline"), 502, 204]), { result: "gave_up", calls: 4, waits: [1000, 3000, 9000] });
});

test("the push handler acks only after the notification shows, and retries inside waitUntil", async () => {
  const worker = loadWorker({ replies: [500, 500, 204] });
  const { settled } = await worker.push({ title: "Alex is free", id: "row-1" });
  assert.equal(await settled, "ok");
  assert.deepEqual(worker.order, ["shown", "ack", "ack", "ack"]);
  assert.deepEqual(worker.delays, [1000, 3000]);
  assert.equal(worker.fetches[0].url, "/api/push/ack");
  assert.deepEqual(JSON.parse(worker.fetches[0].body), { id: "row-1" });
});

test("the push handler sends no ack when showNotification fails", async () => {
  const worker = loadWorker({ show: async () => { throw new TypeError("No notification permission"); } });
  const { settled } = await worker.push({ title: "Alex is free", id: "row-1" });
  await assert.rejects(settled as Promise<unknown>);
  assert.equal(worker.fetches.length, 0);
});

test("a push without a row id shows the notification and sends no ack", async () => {
  const worker = loadWorker();
  const { settled } = await worker.push({ title: "Test" });
  await settled;
  assert.deepEqual(worker.order, ["shown"]);
});

/** Fires notificationclick with a notification stub. Resolves when the handler's waitUntil promise settles. */
async function tap(worker: ReturnType<typeof loadWorker>, data: Record<string, string>) {
  let settled: Promise<unknown> = Promise.resolve();
  let closed = false;
  worker.handlers.notificationclick({
    notification: { data, close: () => { closed = true; } },
    waitUntil: (promise: Promise<unknown>) => { settled = promise; },
  });
  await settled;
  return closed;
}

test("tapping a notification posts open-url to an open window of this origin and focuses it", async () => {
  const calls: string[] = [];
  const other = { url: "https://elsewhere.test/", postMessage: () => { calls.push("other"); }, focus: async () => { calls.push("other-focus"); } };
  const mine = {
    url: "https://hangry.test/",
    postMessage: (msg: unknown) => { calls.push(`post ${JSON.stringify(msg)}`); },
    navigate: (url: string) => { calls.push(`navigate ${url}`); },
    focus: async () => { calls.push("focus"); },
  };
  const worker = loadWorker({ windows: [other, mine] });
  assert.equal(await tap(worker, { url: "/?chat=plan:p1&circle=c1" }), true, "the notification is closed");
  assert.deepEqual(calls, ['post {"type":"open-url","url":"https://hangry.test/?chat=plan:p1&circle=c1"}', "focus"]);
  assert.deepEqual(worker.opened, []);
});

test("tapping a notification falls back to navigate when the window cannot postMessage", async () => {
  const calls: string[] = [];
  const mine = { url: "https://hangry.test/", navigate: (url: string) => { calls.push(`navigate ${url}`); }, focus: async () => { calls.push("focus"); } };
  const worker = loadWorker({ windows: [mine] });
  await tap(worker, { url: "/?chat=plan:p1" });
  assert.deepEqual(calls, ["navigate https://hangry.test/?chat=plan:p1", "focus"]);
});

test("tapping a notification opens a new window with its url when none is open", async () => {
  const worker = loadWorker({ windows: [{ url: "https://elsewhere.test/", focus: async () => {} }] });
  await tap(worker, { url: "/?chat=plan:p2" });
  assert.deepEqual(worker.opened, ["https://hangry.test/?chat=plan:p2"]);
});

/** Fires notificationclick for a note that sits in the tray. Resolves when the handler's waitUntil promise settles. */
async function tapNote(worker: ReturnType<typeof loadWorker>, note: FakeNote) {
  let settled: Promise<unknown> = Promise.resolve();
  worker.handlers.notificationclick({ notification: note, waitUntil: (promise: Promise<unknown>) => { settled = promise; } });
  await settled;
}

test("a push closes same-tag notifications first, shows with renotify, then sets the badge", async () => {
  const worker = loadWorker();
  const old = fakeNote(worker.tray, "chat:c1", "/?chat=c1");
  const other = fakeNote(worker.tray, "plan:p1", "/?plan=p1");
  const { settled } = await worker.push({ title: "New", tag: "chat:c1", url: "/?chat=c1", id: "row-1" });
  await settled;
  assert.equal(old.closed, true);
  assert.equal(other.closed, false);
  assert.deepEqual(JSON.parse(JSON.stringify(worker.shownOptions[0])), {
    body: "Someone is free",
    icon: "/icons/icon-192.png",
    badge: "/icons/badge-96.png",
    tag: "chat:c1",
    renotify: true,
    data: { url: "/?chat=c1", tag: "chat:c1" },
  });
  assert.deepEqual(worker.badges, [2], "the other notification and the new one are left in the fake tray");
  assert.deepEqual(worker.order, ["shown", "ack"]);
});

test("a push with an empty tag does not renotify", async () => {
  const worker = loadWorker();
  const { settled } = await worker.push({ title: "Test", tag: "" });
  await settled;
  assert.equal(!(worker.shownOptions[0] as { renotify?: boolean }).renotify, true, "no renotify without a tag");
});

test("tapping closes every delivered notification with the same url and clears the badge when none remain", async () => {
  const worker = loadWorker();
  const a = fakeNote(worker.tray, "t1", "/?chat=c1");
  const b = fakeNote(worker.tray, "t2", "/?chat=c1");
  await tapNote(worker, a);
  assert.equal(a.closed && b.closed, true);
  assert.deepEqual(worker.badges, ["clear"]);
});

test("tapping sets the badge to the number of other notifications left", async () => {
  const worker = loadWorker();
  const a = fakeNote(worker.tray, "t1", "/?chat=c1");
  fakeNote(worker.tray, "t2", "/?plan=p1");
  fakeNote(worker.tray, "t3", "/?plan=p2");
  await tapNote(worker, a);
  assert.deepEqual(worker.badges, [2]);
});

test("a failing getNotifications, close or setAppBadge never blocks the show or the ack", async () => {
  for (const options of [{ getThrows: true }, { badgeThrows: true }, {}]) {
    const worker = loadWorker(options);
    if (!("getThrows" in options)) fakeNote(worker.tray, "chat:c1", "/?chat=c1", true);
    const { settled } = await worker.push({ title: "New", tag: "chat:c1", id: "row-1" });
    assert.equal(await settled, "ok");
    assert.deepEqual(worker.order, ["shown", "ack"]);
  }
});

test("tapping still navigates when getNotifications throws", async () => {
  const worker = loadWorker({ getThrows: true, windows: [{ url: "https://elsewhere.test/", focus: async () => {} }] });
  await tap(worker, { url: "/?plan=p3" });
  assert.deepEqual(worker.opened, ["https://hangry.test/?plan=p3"]);
});

test("the build label moved to v149 and the worker no longer keeps a cache name of its own", () => {
  assert.equal(/export const APP_VERSION = "(hangry-v\d+)"/.exec(APP)?.[1], "hangry-v275");
  const version = Number(/export const APP_VERSION = "hangry-v(\d+)"/.exec(APP)?.[1]);
  assert.ok(version >= 106);
  assert.doesNotMatch(SOURCE, /const CACHE = /);
  assert.doesNotMatch(SOURCE, /const SHELL = /);
});

test("the worker still skips waiting and claims clients, which the page-side update relies on", () => {
  assert.match(SOURCE, /self\.skipWaiting\(\)/);
  assert.match(SOURCE, /self\.clients\.claim\(\)/);
  const loader = fs.readFileSync(new URL("../public/js/app-update.js", import.meta.url), "utf8");
  assert.match(loader, /AppKit\.sw\.autoReload\(/);
  assert.match(loader, /canReload/);
  const kit = fs.readFileSync(new URL("../public/app-kit/ak-sw-register.js", import.meta.url), "utf8");
  assert.match(kit, /controllerchange/);
  assert.match(kit, /\.update\(\)/);
  assert.match(APP, /initAppUpdates\(/);
  assert.doesNotMatch(APP, /serviceWorker\.register/);
});

test("the worker precaches what the build lists, and activate deletes the old hangry-vN caches only", async () => {
  const worker = loadWorker({ cacheKeys: ["hangry-v103", "hangry-v9", "workbox-precache-v2-https://hangry.test/", "hangry-runtime", "hangry-v1x", "other"] });
  assert.deepEqual(worker.precached, [[]], "precache() gets self.__WB_MANIFEST");
  let settled: Promise<unknown> = Promise.resolve();
  worker.handlers.activate({ waitUntil: (promise: Promise<unknown>) => { settled = promise; } });
  await settled;
  assert.deepEqual(worker.deleted.sort(), ["hangry-runtime", "hangry-v103", "hangry-v9"]);
});

test("the built worker precaches the app shell, the bundle, the changelog, the manifest, the icons and the vendor files", () => {
  const urls = builtPrecache();
  for (const url of ["/", "/js/app.js", "/css/styles.css", "/whats-new.json", "/manifest.webmanifest", "/icons/icon-192.png", "/icons/icon-512.png", "/icons/badge-96.png", "/vendor/leaflet/leaflet.js", "/vendor/leaflet/leaflet.css", "/vendor/protomaps-leaflet/protomaps-leaflet.js"]) {
    assert.ok(urls.includes(url), `${url} is precached`);
  }
  for (const url of ["/privacy", "/privacy.html", "/welcome", "/welcome.html", "/googlee48df27048aaa965.html", "/sw.js"]) {
    assert.ok(!urls.includes(url), `${url} is not precached`);
  }
  assert.ok(urls.includes("/app-kit/ak-sw-push.js"), "the kit's push worker is precached");
  assert.match(readBuilt("sw.js"), /importScripts\(`\/app-kit\/ak-sw-push\.js`\)|importScripts\("\/app-kit\/ak-sw-push\.js"\)/);
  assert.match(readBuilt("app-kit/ak-sw-push.js"), /addEventListener\('push'/);
  assert.doesNotMatch(readBuilt("sw.js"), /addEventListener\(`push`|addEventListener\("push"/, "one push listener: the kit's");
});

/** Reads an RGBA PNG written by scripts/generate-assets.mjs (8-bit, no interlace, filter 0 rows). */
function readRgbaPng(file: URL) {
  const data = fs.readFileSync(file);
  assert.equal(data.subarray(1, 4).toString("latin1"), "PNG");
  const width = data.readUInt32BE(16);
  const height = data.readUInt32BE(20);
  assert.equal(data[24], 8, "8-bit");
  assert.equal(data[25], 6, "RGBA");
  const parts: Buffer[] = [];
  for (let at = 8; at < data.length; ) {
    const length = data.readUInt32BE(at);
    if (data.subarray(at + 4, at + 8).toString("latin1") === "IDAT") parts.push(data.subarray(at + 8, at + 8 + length));
    at += length + 12;
  }
  const raw = zlib.inflateSync(Buffer.concat(parts));
  const stride = width * 4;
  const pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    assert.equal(raw[y * (stride + 1)], 0, "unfiltered rows");
    raw.copy(pixels, y * stride, y * (stride + 1) + 1, (y + 1) * (stride + 1));
  }
  return { width, height, pixels };
}

test("the notification badge is a bold solid silhouette that fills most of the canvas", () => {
  assert.match(SOURCE, /badge: "\/icons\/badge-96\.png"/);
  const { width, height, pixels } = readRgbaPng(new URL("../public/icons/badge-96.png", import.meta.url));
  assert.equal(width, 96);
  assert.equal(height, 96);
  let opaque = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] >= 250) {
      opaque += 1;
      assert.deepEqual([...pixels.subarray(i, i + 3)], [255, 255, 255], "opaque pixels are white");
    }
  }
  // Android keeps only the alpha. A faint or tiny shape vanishes in the status bar.
  assert.ok(opaque / (width * height) >= 0.5, `only ${opaque} of ${width * height} pixels are solid`);
  const centre = (48 * width + 48) * 4;
  assert.equal(pixels[centre + 3], 255, "solid in the middle");
  assert.equal(pixels[3], 0, "clear in the corner");
});

test("the built client bundles every module under public/js, buzzer.js included", () => {
  const bundle = readBuilt("js/app.js");
  assert.ok(builtPrecache().includes("/js/app.js"), "the bundle is precached");
  assert.ok(builtPrecache().includes("/js/buzzer.js"), "the buzzer module is precached");
  // Minified, so check for strings that must survive: the worker registration and an export of the buzzer module.
  assert.match(bundle, /serviceWorker\.register\(`\/sw\.js`\)|serviceWorker\.register\("\/sw\.js"\)/);
  assert.match(readBuilt("js/buzzer.js"), /export\s*\{/);
  const modules = fs.readdirSync(new URL("../public/js/", import.meta.url)).filter((name) => name.endsWith(".js"));
  assert.ok(modules.length > 0);
  assert.ok(bundle.length < modules.reduce((sum, name) => sum + fs.statSync(new URL(`../public/js/${name}`, import.meta.url)).size, 0), "the bundle is smaller than the sources");
});
