/** The lizard clip played with a buzz. It fails silently: the overlay never depends on it. */

export const LIZARD_SRC = "/sounds/lizard.m4a";

/** Gestures that may resume a suspended audio context (touchend and click count on iOS, pointerdown does not). */
const GESTURES = ["click", "touchend", "keydown"];

const defaultContext = () => new (globalThis.AudioContext || globalThis.webkitAudioContext)();
const defaultFetch = (...args) => globalThis.fetch(...args);

/**
 * Plays the clip through Web Audio, never a media element, so the OS shows no media notification or now playing card.
 * One lazy AudioContext, and the clip is fetched and decoded once. The first user gesture (and the first one after the
 * app was in the background) resumes the context. Any failure is ignored.
 */
export function createLizard({ makeContext = defaultContext, fetchClip = defaultFetch, doc = typeof document === "undefined" ? null : document } = {}) {
  let ctx = null;
  let decoded = null;
  let armed = false;
  let watching = false;
  const context = () => (ctx ??= makeContext());

  /** Fetches and decodes the clip once. A failure is forgotten so the next call tries again. */
  function buffer() {
    if (!decoded) {
      const loading = Promise.resolve()
        .then(() => fetchClip(LIZARD_SRC))
        .then((response) => response.arrayBuffer())
        .then((bytes) => context().decodeAudioData(bytes));
      loading.catch(() => { if (decoded === loading) decoded = null; });
      decoded = loading;
    }
    return decoded;
  }

  /** Runs inside a gesture: resume the context and warm the clip, so a buzz from the poll can sound. */
  function unlock() {
    disarm();
    try {
      quiet(context().resume(), arm);
      quiet(buffer());
    } catch {
      /* the next gesture or the next backgrounding tries again */
    }
  }

  /** Listens for the first gesture, in the capture phase so a tap on a button still counts. */
  function arm() {
    if (!doc || armed) return;
    armed = true;
    for (const type of GESTURES) doc.addEventListener(type, unlock, true);
  }

  function disarm() {
    if (!doc || !armed) return;
    armed = false;
    for (const type of GESTURES) doc.removeEventListener(type, unlock, true);
  }

  /** Safe to call twice. Unlocks on the first gesture, and again on the first gesture after the app was in the background. */
  function install() {
    if (!doc) return;
    arm();
    if (watching) return;
    watching = true;
    doc.addEventListener("visibilitychange", () => {
      if (doc.visibilityState === "visible") arm();
    });
  }

  /** Starts a fresh source at the beginning of the clip. A context that is not running asks for another unlock. */
  function play() {
    try {
      const audio = context();
      if (audio.state && audio.state !== "running") arm();
      quiet(audio.resume?.(), arm);
      quiet(buffer().then((clip) => start(audio, clip)), arm);
    } catch {
      /* no sound is fine */
    }
  }

  return { play, install };
}

function start(audio, clip) {
  const source = audio.createBufferSource();
  source.buffer = clip;
  source.connect(audio.destination);
  source.start(0);
}

/** Swallows a rejected promise. `onFail` runs when it was rejected. */
function quiet(promise, onFail) {
  if (promise && typeof promise.catch === "function") promise.catch(() => onFail?.());
}

const lizard = createLizard();

export const playLizard = lizard.play;
export const installLizardUnlock = lizard.install;

installLizardUnlock();
