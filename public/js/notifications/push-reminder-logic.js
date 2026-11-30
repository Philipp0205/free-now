/** When the home "turn on notifications" banner may show. Pure rules: no DOM, no storage, no clock of its own. */

/** Last time the banner was dismissed (or the person answered the push question another way), in ms. */
export const PUSH_REMINDER_KEY = "hangry.pushReminderAt";
export const PUSH_REMINDER_EVERY_MS = 7 * 24 * 60 * 60 * 1000;

/** True when the last dismissal is missing, unreadable, or at least a week before now. */
export function reminderSnoozeOver(lastDismissedAt, now) {
  const at = Number(lastDismissedAt || 0);
  if (!Number.isFinite(at) || at <= 0) return true;
  return now - at >= PUSH_REMINDER_EVERY_MS;
}

/** Can this browser or platform subscribe at all? Same rules as the Enable notifications button. */
export function canSubscribeHere({ vapid, hasApis, platform, standalone, safari, inApp }) {
  if (!vapid || !hasApis) return false;
  if (platform === "ios") return Boolean(standalone && safari);
  if (platform === "android") return !inApp;
  return false;
}

/** Whether to draw the banner. `now` is passed in so the week rule can be tested with a fake clock. */
export function shouldShowPushReminder(input) {
  if (input.pushOn) return false;
  if (input.permission === "denied") return false;
  if (!canSubscribeHere(input)) return false;
  return reminderSnoozeOver(input.lastDismissedAt, input.now);
}
