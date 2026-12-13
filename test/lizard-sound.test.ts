import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { staticHeaders } from "../src/lib/static.js";
import { LIZARD_SRC, createLizard, installLizardUnlock, playLizard } from "../public/js/buzzer/lizard-sound.js";
import { withApp } from "./http.js";

/** A document that only records listeners, so a test can fire a gesture by name. */
function fakeDoc() {
  const listeners = new Map<string, Array<() => void>>();
  const doc = {
    visibilityState: "visible",
    addEventListener: (type: string, fn: () => void) => { listeners.set(type, [...(listeners.get(type) ?? []), fn]); },
    removeEventListener: (type: string, fn: () => void) => { listeners.set(type, (listeners.get(type) ?? []).filter((item) => item !== fn)); },
  };
  const fire = (type: string) => { for (const fn of [...(listeners.get(type) ?? [])]) fn(); };
  const count = (type: string) => (listeners.get(type) ?? []).length;
  return { doc, fire, count };
}

/** A fake AudioContext and fetch that log what the lizard does, with switches for the failure modes. */
function fakeAudio(options: { state?: string; resume?: () => Promise<void>; decode?: () => Promise<unknown> } = {}) {
  const log: string[] = [];
  const counts = { contexts: 0, fetches: 0, decodes: 0, starts: 0 };
  const urls: string[] = [];
  const clip = { clip: true };
  const ctx = {
    state: options.state ?? "running",
    destination: {},
    resume: options.resume ?? (() => { log.push("resume"); return Promise.resolve(); }),
    decodeAudioData: options.decode ?? (() => { counts.decodes += 1; return Promise.resolve(clip); }),
    createBufferSource: () => {
      const source = {
        buffer: null as unknown,
        connect: () => { log.push("connect"); },
        start: (when: number) => { counts.starts += 1; log.push(`start ${when} ${source.buffer === clip}`); },
      };
      return source;
    },
  };
  const makeContext = () => { counts.contexts += 1; return ctx; };
  const fetchClip = (url: string) => {
    counts.fetches += 1;
    urls.push(url);
    return Promise.resolve({ arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)) });
  };
  return { ctx, log, counts, urls, makeContext, fetchClip };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

test("playLizard builds one context, fetches and decodes the clip once, and starts a source per buzz", async () => {
  const audio = fakeAudio();
  const lizard = createLizard({ makeContext: audio.makeContext, fetchClip: audio.fetchClip as never, doc: null });
  lizard.play();
  await settle();
  lizard.play();
  await settle();
  assert.deepEqual(audio.counts, { contexts: 1, fetches: 1, decodes: 1, starts: 2 });
  assert.deepEqual(audio.urls, [LIZARD_SRC]);
  assert.ok(audio.log.includes("start 0 true"), "the source plays the decoded clip from the start");
});

test("the first gesture resumes the context and warms the clip, then the buzz reuses both", async () => {
  const { doc, fire, count } = fakeDoc();
  const audio = fakeAudio();
  const lizard = createLizard({ makeContext: audio.makeContext, fetchClip: audio.fetchClip as never, doc });
  lizard.install();
  lizard.install();
  for (const type of ["click", "touchend", "keydown"]) assert.equal(count(type), 1, `${type} is listened to once`);
  fire("touchend");
  await settle();
  assert.equal(audio.log[0], "resume");
  assert.equal(audio.counts.fetches, 1);
  assert.equal(audio.counts.starts, 0, "an unlock makes no sound");
  for (const type of ["click", "touchend", "keydown"]) assert.equal(count(type), 0, `${type} is released after the unlock`);
  fire("click");
  lizard.play();
  await settle();
  assert.deepEqual(audio.counts, { contexts: 1, fetches: 1, decodes: 1, starts: 1 });
});

test("coming back to the app unlocks again on the next gesture, and a suspended or blocked buzz asks for it too", async () => {
  const { doc, fire, count } = fakeDoc();
  const audio = fakeAudio();
  const lizard = createLizard({ makeContext: audio.makeContext, fetchClip: audio.fetchClip as never, doc });
  lizard.install();
  fire("click");
  assert.equal(count("click"), 0);
  fire("visibilitychange");
  assert.equal(count("click"), 1, "visible again: wait for a gesture");
  fire("click");
  audio.ctx.state = "suspended";
  lizard.play();
  await settle();
  assert.equal(count("click"), 1, "a context that is not running re-arms the unlock");

  const blocked = fakeAudio({ resume: () => Promise.reject(new Error("NotAllowedError")) });
  const second = fakeDoc();
  const other = createLizard({ makeContext: blocked.makeContext, fetchClip: blocked.fetchClip as never, doc: second.doc });
  other.install();
  second.fire("click");
  await settle();
  assert.equal(second.count("click"), 1, "a rejected resume() re-arms the unlock");
});

test("installLizardUnlock is a no-op without a document, and a second call is harmless", () => {
  assert.equal(typeof document, "undefined");
  assert.doesNotThrow(() => installLizardUnlock());
  assert.doesNotThrow(() => installLizardUnlock());
  assert.doesNotThrow(() => playLizard());
});

test("a failing fetch, decode, resume or context throws nothing, leaks no rejection and tries again next time", async () => {
  let unhandled = 0;
  const onUnhandled = () => { unhandled += 1; };
  process.on("unhandledRejection", onUnhandled);
  try {
    const failures = [
      fakeAudio({ decode: () => Promise.reject(new Error("bad data")) }),
      fakeAudio({ resume: () => Promise.reject(new Error("NotAllowedError")) }),
    ];
    for (const audio of failures) {
      const { doc, fire } = fakeDoc();
      const lizard = createLizard({ makeContext: audio.makeContext, fetchClip: audio.fetchClip as never, doc });
      lizard.install();
      assert.doesNotThrow(() => fire("click"));
      assert.doesNotThrow(() => lizard.play());
    }
    const noFetch = createLizard({ makeContext: fakeAudio().makeContext, fetchClip: (() => Promise.reject(new Error("offline"))) as never, doc: null });
    assert.doesNotThrow(() => noFetch.play());
    const noContext = createLizard({ makeContext: () => { throw new Error("no AudioContext"); }, doc: null });
    assert.doesNotThrow(() => noContext.play());
    const throwingStart = fakeAudio();
    throwingStart.ctx.createBufferSource = () => { throw new Error("nope"); };
    assert.doesNotThrow(() => createLizard({ makeContext: throwingStart.makeContext, fetchClip: throwingStart.fetchClip as never, doc: null }).play());
    await settle();
    assert.equal(unhandled, 0);

    let fail = true;
    const retry = fakeAudio({ decode: () => (fail ? Promise.reject(new Error("bad")) : Promise.resolve({})) });
    const lizard = createLizard({ makeContext: retry.makeContext, fetchClip: retry.fetchClip as never, doc: null });
    lizard.play();
    await settle();
    fail = false;
    lizard.play();
    await settle();
    assert.equal(retry.counts.fetches, 2, "a failed load is not cached");
    assert.equal(retry.counts.starts, 1);
  } finally {
    process.off("unhandledRejection", onUnhandled);
  }
});

test("the clip is a small file the server labels audio/mp4", () => {
  const file = new URL(`../public${LIZARD_SRC}`, import.meta.url);
  assert.ok(fs.statSync(file).size < 256 * 1024);
  assert.equal(staticHeaders(".m4a", 1)["content-type"], "audio/mp4");
});

test("the lizard module never creates a media element or touches mediaSession", () => {
  const source = fs.readFileSync(new URL("../public/js/buzzer/lizard-sound.js", import.meta.url), "utf8");
  assert.doesNotMatch(source, /new Audio\b|createElement\(["'](audio|video)|mediaSession|HTMLMediaElement/);
});

test("GET /sounds/lizard.m4a answers the whole file without Range, a 206 slice with one, and a 416 out of range", async () => {
  await withApp(async ({ port }) => {
    const url = `http://127.0.0.1:${port}${LIZARD_SRC}`;
    const size = fs.statSync(new URL(`../public${LIZARD_SRC}`, import.meta.url)).size;

    const whole = await fetch(url);
    assert.equal(whole.status, 200);
    assert.equal(whole.headers.get("content-type"), "audio/mp4");
    assert.equal(whole.headers.get("accept-ranges"), "bytes");
    assert.equal(whole.headers.get("cache-control"), "no-cache");
    assert.equal((await whole.arrayBuffer()).byteLength, size);

    const slice = await fetch(url, { headers: { range: "bytes=0-1" } });
    assert.equal(slice.status, 206);
    assert.equal(slice.headers.get("content-type"), "audio/mp4");
    assert.equal(slice.headers.get("accept-ranges"), "bytes");
    assert.equal(slice.headers.get("cache-control"), "no-cache");
    assert.ok(slice.headers.get("content-range")?.startsWith("bytes 0-1/"), slice.headers.get("content-range") ?? "");
    assert.equal(slice.headers.get("content-range"), `bytes 0-1/${size}`);
    assert.equal((await slice.arrayBuffer()).byteLength, 2);

    const tail = await fetch(url, { headers: { range: "bytes=-4" } });
    assert.equal(tail.status, 206);
    assert.equal(tail.headers.get("content-range"), `bytes ${size - 4}-${size - 1}/${size}`);

    const bad = await fetch(url, { headers: { range: `bytes=${size + 10}-` } });
    assert.equal(bad.status, 416);
    assert.equal(bad.headers.get("content-range"), `bytes */${size}`);
    await bad.arrayBuffer();

    const head = await fetch(url, { method: "HEAD", headers: { range: "bytes=0-1" } });
    assert.equal(head.status, 206);
    assert.equal(head.headers.get("content-length"), "2");
  });
});

test("other static files still ignore Range and send 200", async () => {
  await withApp(async ({ port }) => {
    const response = await fetch(`http://127.0.0.1:${port}/whats-new.json`, { headers: { range: "bytes=0-1" } });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-range"), null);
    await response.arrayBuffer();
  });
});
