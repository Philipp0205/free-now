import { createPushThrottle } from "../app-kit/push-throttle.ts";

/**
 * Push anti-spam. In-memory, one server process, keyed by user id. The rules are the kit's (createPushThrottle);
 * this file keeps Hangry's critical kinds, the one live throttle and the PUSH_THROTTLE=off switch the kit leaves out.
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

export type Throttle = { check(userId: string, kind: string, refId: string | null, now: number, skipCollapse?: boolean): "ok" | "collapse" | "cap" };

/** A throttle with its own state. Allowed pushes are recorded; skipped ones are not. */
export function createThrottle(): Throttle {
  return createPushThrottle({ collapseMs: COLLAPSE_MS, maxPerHour: MAX_PUSH_PER_HOUR, capWindowMs: CAP_WINDOW_MS, criticalKinds: CRITICAL_KINDS });
}

/** The throttle notifyUsers uses. */
export const pushThrottle = createThrottle();

// Tests that count several pushes to one person in a row start the app with PUSH_THROTTLE=off. On by default.
const enabled = () => process.env.PUSH_THROTTLE !== "off";

/** The verdict for one notice from the live throttle. */
export function checkPush(userId: string, kind: string, refId: string | null, now: number, skipCollapse = false): "ok" | "collapse" | "cap" {
  return enabled() ? pushThrottle.check(userId, kind, refId, now, skipCollapse) : "ok";
}
