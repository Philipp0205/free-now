import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { canReloadNow, hasUnsentInput, isTypingTarget, readGuard } from "../public/js/app-update.js";

test("typing in a text field, a textarea or an editable element blocks a reload", () => {
  assert.equal(isTypingTarget({ tagName: "TEXTAREA" }), true);
  assert.equal(isTypingTarget({ tagName: "INPUT", type: "text" }), true);
  assert.equal(isTypingTarget({ tagName: "INPUT" }), true);
  assert.equal(isTypingTarget({ tagName: "DIV", isContentEditable: true }), true);
  assert.equal(isTypingTarget({ tagName: "INPUT", type: "checkbox" }), false);
  assert.equal(isTypingTarget({ tagName: "BUTTON" }), false);
  assert.equal(isTypingTarget({ tagName: "BODY" }), false);
  assert.equal(isTypingTarget(null), false);
});

test("unsent input is any non-blank draft or a queued chat message", () => {
  assert.equal(hasUnsentInput({ drafts: ["", "  ", undefined, null] }), false);
  assert.equal(hasUnsentInput({ drafts: ["", "pizza?"] }), true);
  assert.equal(hasUnsentInput({ drafts: [], queued: true }), true);
  assert.equal(hasUnsentInput(), false);
});

test("a reload is allowed only when nobody is typing and nothing is unsent", () => {
  assert.equal(canReloadNow({ typing: false, unsent: false }), true);
  assert.equal(canReloadNow({ typing: true, unsent: false }), false);
  assert.equal(canReloadNow({ typing: false, unsent: true }), false);
  assert.equal(canReloadNow({ typing: true, unsent: true }), false);
  assert.equal(canReloadNow(), true);
  assert.equal(canReloadNow({ chatOpen: true }), false);
  assert.equal(canReloadNow({ typing: true, unsent: true, chatOpen: true }), false);
  assert.equal(canReloadNow({ typing: false, unsent: false, chatOpen: false }), true);
});

function fakeDoc({ active = { tagName: "BODY" }, chatInput = null as string | null, sheetFields = [] as Array<Record<string, unknown>> } = {}) {
  return {
    activeElement: active,
    getElementById: (id: string) => (id === "chat-input" && chatInput !== null ? { value: chatInput } : null),
    querySelectorAll: () => sheetFields,
  } as unknown as Document;
}

test("readGuard sees a focused field, an unsent composer, an unsent sheet field and a queued message", () => {
  assert.deepEqual(readGuard({ chatDraft: "" }, fakeDoc()), { typing: false, chatOpen: false, unsent: false });
  assert.deepEqual(readGuard({ chatDraft: "" }, fakeDoc({ active: { tagName: "TEXTAREA" } })), { typing: true, chatOpen: false, unsent: false });
  assert.deepEqual(readGuard({ chatDraft: "hi" }, fakeDoc()), { typing: false, chatOpen: false, unsent: true });
  assert.deepEqual(readGuard({ chatDraft: "" }, fakeDoc({ chatInput: "half a thought" })), { typing: false, chatOpen: false, unsent: true });
  const note = { tagName: "INPUT", type: "text", value: "Rooftop coffee" };
  assert.deepEqual(readGuard({ chatDraft: "" }, fakeDoc({ sheetFields: [note] })), { typing: false, chatOpen: false, unsent: true });
  const empty = { tagName: "INPUT", type: "text", value: "" };
  assert.deepEqual(readGuard({ chatDraft: "" }, fakeDoc({ sheetFields: [empty] })), { typing: false, chatOpen: false, unsent: false });
  const readOnly = { tagName: "INPUT", type: "text", value: "https://example.test/feed", readOnly: true };
  assert.deepEqual(readGuard({ chatDraft: "" }, fakeDoc({ sheetFields: [readOnly] })), { typing: false, chatOpen: false, unsent: false });
  assert.deepEqual(readGuard({ chatDraft: "", chatQueue: { text: "x" } }, fakeDoc()), { typing: false, chatOpen: false, unsent: true });
});

test("readGuard reports an open chat", () => {
  assert.equal(readGuard({ chatDraft: "", chat: { ref: "plan:1" } }, fakeDoc()).chatOpen, true);
  assert.equal(readGuard({ chatDraft: "", chat: null }, fakeDoc()).chatOpen, false);
  assert.equal(readGuard({ chatDraft: "" }, fakeDoc()).chatOpen, false);
});

test("readGuard holds the reload while the What's New sheet is open, not for other sheets", () => {
  assert.equal(readGuard({ chatDraft: "", sheet: "whats-new" }, fakeDoc()).chatOpen, true);
  assert.equal(readGuard({ chatDraft: "", sheet: "settings" }, fakeDoc()).chatOpen, false);
  assert.equal(readGuard({ chatDraft: "", sheet: null }, fakeDoc()).chatOpen, false);
});

/** The kit's default check window, which the app keeps. */
const CHECK_MS = 60_000;
const KIT = fs.readFileSync("public/app-kit/ak-sw-register.js", "utf8");

type Worker = { state: string; addEventListener: (type: string, fn: () => void) => void };

/** The kit's autoReload with Spontaco's canReload, over a fake service worker container, registration, clock and timers. */
function rig(options: { controller?: boolean; guard?: { typing: boolean; unsent: boolean }; found?: "none" | "activates" | "redundant" | "hangs" } = {}) {
  const listeners: Record<string, Array<() => void>> = {};
  const sw = {
    controller: options.controller === false ? null : {},
    addEventListener: (type: string, fn: () => void) => { (listeners[type] ||= []).push(fn); },
    removeEventListener: () => {},
    getRegistration: async () => registration,
  };
  const worker: Worker & { fire: () => void } = {
    state: "installing",
    addEventListener: (type, fn) => { if (type === "statechange") (listeners.statechange ||= []).push(fn); },
    fire: () => (listeners.statechange || []).forEach((fn) => fn()),
  };
  const calls = { update: 0, reload: 0 };
  const registration: { installing: Worker | null; waiting: null; update: () => Promise<void>; addEventListener: () => void } = {
    installing: null,
    waiting: null,
    addEventListener: () => {},
    update: async () => {
      calls.update += 1;
      if (options.found && options.found !== "none") {
        registration.installing = worker;
        if (options.found === "activates") queueMicrotask(() => { worker.state = "activated"; worker.fire(); });
        if (options.found === "redundant") queueMicrotask(() => { worker.state = "redundant"; worker.fire(); });
      }
    },
  };
  let clock = 1_000_000;
  let nextId = 1;
  let timers: Array<{ id: number; at: number; fn: () => void }> = [];
  const guard = { typing: options.guard?.typing ?? false, unsent: options.guard?.unsent ?? false };
  const win: any = {};
  vm.runInNewContext(KIT, {
    window: win,
    navigator: { serviceWorker: sw },
    document: { activeElement: null, addEventListener: () => {}, removeEventListener: () => {}, visibilityState: "visible" },
    location: { reload: () => { calls.reload += 1; } },
    Date: { now: () => clock },
    setTimeout: (fn: () => void, ms: number) => { const id = nextId++; timers.push({ id, at: clock + ms, fn }); return id; },
    clearTimeout: (id: number) => { timers = timers.filter((timer) => timer.id !== id); },
  });
  const updater = win.AppKit.sw.autoReload({ canReload: () => canReloadNow(guard) });
  return {
    updater,
    calls,
    guard,
    controllerChange: () => (listeners.controllerchange || []).forEach((fn) => fn()),
    advance(ms: number) {
      clock += ms;
      const due = timers.filter((timer) => timer.at <= clock);
      timers = timers.filter((timer) => timer.at > clock);
      due.forEach((timer) => timer.fn());
    },
    settle: () => new Promise((resolve) => setTimeout(resolve, 5)),
  };
}

test("a new build that takes over reloads once, and a second controllerchange does not reload again", async () => {
  const t = rig();
  t.controllerChange();
  assert.equal(t.calls.reload, 1);
  t.controllerChange();
  t.updater.retry();
  t.advance(10_000);
  assert.equal(t.calls.reload, 1, "no reload loop");
});

test("the first worker claiming a page that had none is an install, not an update, and does not reload", async () => {
  const t = rig({ controller: false });
  t.controllerChange();
  assert.equal(t.calls.reload, 0);
  t.controllerChange();
  assert.equal(t.calls.reload, 1, "a later takeover is an update");
});

test("while the person is typing the reload waits, and applies once the field is left", async () => {
  const t = rig({ guard: { typing: true, unsent: false } });
  t.controllerChange();
  assert.equal(t.calls.reload, 0);
  t.advance(1_000);
  assert.equal(t.calls.reload, 0, "still typing");
  t.guard.typing = false;
  t.updater.retry();
  assert.equal(t.calls.reload, 1);
  t.advance(5_000);
  assert.equal(t.calls.reload, 1);
});

test("unsent composer or sheet text holds the reload until it is gone, found by the retry timer too", async () => {
  const t = rig({ guard: { typing: false, unsent: true } });
  t.controllerChange();
  assert.equal(t.calls.reload, 0);
  t.advance(1_000);
  assert.equal(t.calls.reload, 0);
  t.guard.unsent = false;
  t.advance(1_000);
  assert.equal(t.calls.reload, 1, "the retry timer applies it on the next safe moment");
  t.advance(5_000);
  assert.equal(t.calls.reload, 1);
});

test("a held reload also applies on the next pull", async () => {
  const t = rig({ guard: { typing: false, unsent: true }, found: "none" });
  t.controllerChange();
  assert.equal(t.calls.reload, 0);
  t.guard.unsent = false;
  const release = t.updater.holdReload();
  assert.equal(t.calls.reload, 0, "a pull in flight keeps the spinner first");
  release();
  assert.equal(t.calls.reload, 1);
});

test("a pull checks for a new worker every time, and reloads after the hold is released, not before", async () => {
  const t = rig({ found: "activates" });
  const release = t.updater.holdReload();
  const found = t.updater.checkNow({ force: true });
  await t.settle();
  t.controllerChange();
  assert.equal(await found, true);
  assert.equal(t.calls.update, 1);
  assert.equal(t.calls.reload, 0, "held while the spinner is up");
  release();
  assert.equal(t.calls.reload, 1);
  release();
  assert.equal(t.calls.reload, 1, "releasing twice does nothing");
  await t.updater.checkNow({ force: true });
  assert.equal(t.calls.update, 2, "a pull always asks");
  t.controllerChange();
  assert.equal(t.calls.reload, 1, "a second pull on the new build does not reload");
});

test("coming back to the app checks at most once a minute", async () => {
  const t = rig();
  await t.updater.checkNow();
  assert.equal(t.calls.update, 0, "the watch just started, so the first visible is inside the window");
  t.advance(CHECK_MS - 1);
  await t.updater.checkNow();
  assert.equal(t.calls.update, 0);
  t.advance(1);
  await t.updater.checkNow();
  assert.equal(t.calls.update, 1);
  await t.updater.checkNow();
  assert.equal(t.calls.update, 1, "the check just made starts a new window");
  t.advance(CHECK_MS);
  await t.updater.checkNow();
  assert.equal(t.calls.update, 2);
  await t.updater.checkNow({ force: true });
  assert.equal(t.calls.update, 3, "a pull ignores the window");
});

test("a failed or redundant worker does not reload, and a worker that never activates does not hold a pull", async () => {
  const redundant = rig({ found: "redundant" });
  assert.equal(await redundant.updater.checkNow({ force: true }), false);
  assert.equal(redundant.calls.reload, 0);

  const hangs = rig({ found: "hangs" });
  const waiting = hangs.updater.checkNow({ force: true });
  await hangs.settle();
  hangs.advance(10_000);
  assert.equal(await waiting, false, "a worker that never activates does not hold the pull");
});
