import { state } from "../state.js";
import { el } from "../lib.js";
import { sheetIsOpen } from "../sheets.js";
import { currentSignals, onEnablePush, snoozePushReminder } from "../push-install.js";
import { PUSH_REMINDER_KEY, shouldShowPushReminder } from "./push-reminder-logic.js";
import { PUSH_REMINDER_COPY as COPY } from "./push-reminder-copy.js";

/** Reads the browser and app state the rules need. */
function reminderInput() {
  const signals = currentSignals();
  return {
    vapid: Boolean(state.meta?.vapidPublicKey),
    hasApis: "Notification" in window && "PushManager" in window,
    permission: signals.permission,
    platform: signals.platform,
    standalone: signals.standalone,
    safari: signals.safari,
    inApp: signals.inApp,
    pushOn: state.pushOn,
    lastDismissedAt: localStorage.getItem(PUSH_REMINDER_KEY),
    now: Date.now(),
  };
}

/** Nothing else owns the screen, and the reminder check has finished. */
function homeIsQuiet() {
  return Boolean(state.token && state.me?.circle)
    && state.remindersChecked
    && !state.chat
    && !state.past
    && !sheetIsOpen();
}

/** The in-flow banner at the top of Now, or null when it should not show. */
export function pushReminderBanner() {
  if (!homeIsQuiet() || !shouldShowPushReminder(reminderInput())) return null;
  return el("section", { class: "push-reminder", "aria-label": COPY.label }, [
    el("div", { class: "copy" }, [
      el("strong", { text: COPY.title }),
      el("span", { text: COPY.reason }),
    ]),
    el("div", { class: "actions" }, [
      el("button", {
        class: "btn",
        type: "button",
        text: state.pushBusy ? COPY.waiting : COPY.turnOn,
        disabled: state.pushBusy,
        onclick: () => { void onEnablePush(); },
      }),
      el("button", { class: "btn ghost", type: "button", text: COPY.dismiss, onclick: snoozePushReminder }),
    ]),
  ]);
}
