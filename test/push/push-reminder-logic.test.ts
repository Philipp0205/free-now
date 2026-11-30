import assert from "node:assert/strict";
import test from "node:test";
import {
  PUSH_REMINDER_EVERY_MS, canSubscribeHere, reminderSnoozeOver, shouldShowPushReminder,
} from "../../public/js/notifications/push-reminder-logic.js";

const NOW = Date.parse("2026-11-30T12:00:00Z");
const DAY = 24 * 60 * 60 * 1000;

/** An Android Chrome phone with notifications off, never dismissed: the banner shows. */
const due = {
  vapid: true,
  hasApis: true,
  permission: "default",
  platform: "android",
  standalone: false,
  safari: false,
  inApp: false,
  pushOn: false,
  lastDismissedAt: null as string | null,
  now: NOW,
};

test("the banner shows when notifications are off and it was never dismissed", () => {
  assert.equal(shouldShowPushReminder(due), true);
  assert.equal(shouldShowPushReminder({ ...due, lastDismissedAt: "" }), true);
  assert.equal(shouldShowPushReminder({ ...due, lastDismissedAt: "garbage" }), true);
});

test("the banner is hidden when notifications are already on", () => {
  assert.equal(shouldShowPushReminder({ ...due, permission: "granted", pushOn: true }), false);
});

test("the banner shows for a granted phone the server does not know yet", () => {
  assert.equal(shouldShowPushReminder({ ...due, permission: "granted", pushOn: false }), true);
});

test("the banner is hidden when the browser has blocked notifications", () => {
  assert.equal(shouldShowPushReminder({ ...due, permission: "denied" }), false);
});

test("the banner is hidden when push is not supported here", () => {
  assert.equal(shouldShowPushReminder({ ...due, hasApis: false }), false);
  assert.equal(shouldShowPushReminder({ ...due, vapid: false }), false);
  assert.equal(shouldShowPushReminder({ ...due, inApp: true }), false);
  assert.equal(shouldShowPushReminder({ ...due, platform: "other" }), false);
  assert.equal(shouldShowPushReminder({ ...due, platform: "ios", standalone: false, safari: true }), false);
  assert.equal(shouldShowPushReminder({ ...due, platform: "ios", standalone: true, safari: false }), false);
  assert.equal(shouldShowPushReminder({ ...due, platform: "ios", standalone: true, safari: true }), true);
});

test("the banner stays hidden for a week after a dismissal and returns after that", () => {
  const dismissed = String(NOW - 1000);
  assert.equal(shouldShowPushReminder({ ...due, lastDismissedAt: dismissed }), false);
  assert.equal(shouldShowPushReminder({ ...due, lastDismissedAt: String(NOW - 6 * DAY) }), false);
  assert.equal(shouldShowPushReminder({ ...due, lastDismissedAt: dismissed, now: NOW + PUSH_REMINDER_EVERY_MS - 2000 }), false);
  assert.equal(shouldShowPushReminder({ ...due, lastDismissedAt: dismissed, now: NOW + PUSH_REMINDER_EVERY_MS - 1000 }), true);
  assert.equal(shouldShowPushReminder({ ...due, lastDismissedAt: String(NOW - 8 * DAY) }), true);
});

test("the snooze rule and the platform rule on their own", () => {
  assert.equal(reminderSnoozeOver(null, NOW), true);
  assert.equal(reminderSnoozeOver(String(NOW - 7 * DAY), NOW), true);
  assert.equal(reminderSnoozeOver(String(NOW - 7 * DAY + 1), NOW), false);
  assert.equal(canSubscribeHere(due), true);
  assert.equal(canSubscribeHere({ ...due, vapid: false }), false);
});
