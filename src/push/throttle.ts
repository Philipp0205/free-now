/**
 * Push anti-spam. In-memory, one server process, keyed by user id.
 * "No push for what the user is looking at" is covered for chat only (unread check in chat.ts).
 * The server has no other presence signal and none is added here.
 */

/** Same user, same (kind, refId): a second push inside this window is not sent. */
export const COLLAPSE_MS = 2 * 60 * 1000;
/** Most non-critical pushes one user gets per rolling hour. */
export const MAX_PUSH_PER_HOUR = 10;
/** Length of the rolling window for the cap. */
export const CAP_WINDOW_MS = 60 * 60 * 1000;

/** Kinds that are never throttled or counted: the person must always hear them. */
export const CRITICAL_KINDS = new Set([
  "plan-change",
  "removed",
  "plan-remind",
  "social-start",
  "circle-deleted",
  "ended",
  "test",
  "auth",
  "recover",
  "verify",
  "session",
  "agent",
]);

export type Throttle = { check(userId: string, kind: string, refId: string | null, now: number): "ok" | "collapse" | "cap" };

/** A throttle with its own state. Allowed pushes are recorded; skipped ones are not. */
export function createThrottle(): Throttle {
  const sent = new Map<string, Array<{ at: number; key: string }>>();
  return {
    check(userId, kind, refId, now) {
      if (CRITICAL_KINDS.has(kind)) return "ok";
      const recent = (sent.get(userId) ?? []).filter((entry) => now - entry.at < CAP_WINDOW_MS);
      const key = `${kind}:${refId ?? ""}`;
      let verdict: "ok" | "collapse" | "cap" = "ok";
      if (recent.some((entry) => entry.key === key && now - entry.at < COLLAPSE_MS)) verdict = "collapse";
      else if (recent.length >= MAX_PUSH_PER_HOUR) verdict = "cap";
      else recent.push({ at: now, key });
      if (recent.length === 0) sent.delete(userId);
      else sent.set(userId, recent);
      prune(sent, now);
      return verdict;
    },
  };
}

/** Drop users whose newest push is out of the window, so the map cannot grow without bound. */
function prune(sent: Map<string, Array<{ at: number; key: string }>>, now: number): void {
  for (const [userId, entries] of sent) {
    if (entries.length === 0 || now - entries[entries.length - 1].at >= CAP_WINDOW_MS) sent.delete(userId);
  }
}

/** The throttle notifyUsers uses. */
export const pushThrottle = createThrottle();

let enabled = true;

/** Tests that count several pushes to one person in a row switch the live throttle off. On by default. */
export function setPushThrottleEnabled(on: boolean): void {
  enabled = on;
}

/** The verdict for one notice from the live throttle. */
export function checkPush(userId: string, kind: string, refId: string | null, now: number): "ok" | "collapse" | "cap" {
  return enabled ? pushThrottle.check(userId, kind, refId, now) : "ok";
}
