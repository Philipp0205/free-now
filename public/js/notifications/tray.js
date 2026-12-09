/** Page side of the notification tray: when the app is in front, delivered notifications and the badge are stale. */

/** True only when the person allowed notifications, so we never touch the tray (or ask) otherwise. */
export function canCleanTray(permission) {
  return permission === "granted";
}

/** Best effort: close every delivered notification and clear the app badge. Never rejects. */
export async function cleanTray(env = globalThis) {
  try {
    if (!canCleanTray(env.Notification?.permission)) return;
    const nav = env.navigator;
    if (nav?.serviceWorker?.ready) {
      const registration = await nav.serviceWorker.ready;
      const list = (await registration.getNotifications?.()) ?? [];
      for (const note of list) {
        try {
          note.close();
        } catch {
          /* best effort */
        }
      }
    }
    await nav?.clearAppBadge?.();
  } catch {
    /* iOS support is partial. Nothing here may break the app. */
  }
}

/** Clean now, and again each time the page comes back to the front (visibilitychange to visible, pageshow). */
export function startTrayCleanup() {
  void cleanTray();
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) void cleanTray();
  });
  window.addEventListener("pageshow", () => void cleanTray());
}
