import { cleanupOutdatedCaches, matchPrecache, precache } from "workbox-precaching";

// The kit's push worker: show, badge, ack and click. It adds its listeners right here, while the worker script first runs.
// /app-kit/ak-sw-push.js is a classic script that the build copies and precaches (globPatterns app-kit/**/*.js).
importScripts("/app-kit/ak-sw-push.js");
self.AppKitSW.push({
  fallback: { title: "Spontaco", body: "Someone is free", url: "/", tag: "hangry" },
  icon: "/icons/icon-192.png",
  badge: "/icons/badge-96.png",
  ackUrl: "/api/push/ack",
  renotify: true,
});

/** Pages and files fetched after the install. Workbox owns the precache; this one is ours. */
const RUNTIME = "hangry-runtime";
/** Caches of the hand-written worker (hangry-v103 and older). Deleted on activate so phones do not keep them. */
const OLD_CACHE = /^hangry-v\d+$/;

// The Vite build fills in the list: app shell, bundled JS and CSS, whats-new.json, icons, manifest, vendor files.
precache(self.__WB_MANIFEST);
cleanupOutdatedCaches();

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((key) => OLD_CACHE.test(key) || key === RUNTIME).map((key) => caches.delete(key)))),
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || event.request.method !== "GET") return;
  // Calendar feeds carry a private token and plan details: never cache them.
  if (url.pathname.startsWith("/cal/")) return;
  // Search Console checks this file and the privacy page: a failed fetch must never answer with the app shell.
  if (url.pathname === "/googlee48df27048aaa965.html" || url.pathname === "/privacy" || url.pathname === "/privacy/") return;
  // Short sounds are read in byte ranges by iOS: slice the whole file into a 206 (offline too). Never cache the slice.
  if (url.pathname.startsWith("/sounds/") && event.request.headers.has("range")) {
    event.respondWith(soundSlice(event.request));
    return;
  }
  // Basemap archives are read in byte ranges: never cache them (a 206 cannot go in the Cache API).
  if (url.pathname.startsWith("/tiles/") || event.request.headers.has("range")) return;
  // Share pages carry a plan title: never keep them, fall back to the app shell offline.
  if (url.pathname.startsWith("/p/")) {
    event.respondWith(fetch(event.request).catch(() => matchPrecache("/")));
    return;
  }
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        const copy = response.clone();
        caches.open(RUNTIME).then((cache) => cache.put(event.request, copy)).catch(() => {});
        return response;
      })
      .catch(() =>
        caches
          .open(RUNTIME)
          .then((cache) => cache.match(event.request))
          .then((cached) => cached || matchPrecache(event.request))
          .then((cached) => cached || matchPrecache("/")),
      ),
  );
});

/** The whole sound from the runtime cache or a Range-less fetch (kept for offline), answered as a 206 slice. */
async function soundSlice(request) {
  try {
    const cache = await caches.open(RUNTIME);
    let whole = await cache.match(request.url);
    if (!whole) {
      whole = await fetch(request.url);
      if (whole.status === 200) cache.put(request.url, whole.clone()).catch(() => {});
    }
    if (whole.status !== 200) return whole;
    return sliceOf(await whole.arrayBuffer(), request.headers.get("range"), whole.headers.get("content-type"));
  } catch {
    return fetch(request);
  }
}

/** One `bytes=a-b`, `bytes=a-` or `bytes=-n` range of `bytes` as a 206, or a 416 when it is outside the file. */
function sliceOf(bytes, header, type) {
  const size = bytes.byteLength;
  const match = /^bytes=(\d*)-(\d*)$/.exec((header || "").trim());
  const [from, to] = match ? [match[1], match[2]] : ["", ""];
  const start = from === "" ? Math.max(0, size - Number(to)) : Number(from);
  const end = from === "" || to === "" ? size - 1 : Math.min(Number(to), size - 1);
  if (!match || (from === "" && (to === "" || to === "0")) || start >= size || start > end) {
    return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
  }
  return new Response(bytes.slice(start, end + 1), {
    status: 206,
    headers: {
      "Content-Type": type || "audio/mp4",
      "Content-Range": `bytes ${start}-${end}/${size}`,
      "Content-Length": String(end - start + 1),
      "Accept-Ranges": "bytes",
    },
  });
}
