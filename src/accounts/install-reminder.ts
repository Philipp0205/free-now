import type { DatabaseSync } from "node:sqlite";
import type { Mailer } from "../app-kit/mailer.ts";
import { claimInstallReminder, type InstallPlatform, releaseInstallReminder } from "../db.js";
import { installReminderMessage } from "./install-reminder-copy.js";

const HOUR_MS = 60 * 60 * 1000;

type Row = { id: string; email: string; install_platform: InstallPlatform | null };

/** Mails each not-yet-installed user once, 1 to 24 hours after signup. Returns how many were sent. */
export async function sendInstallReminders(opts: {
  db: DatabaseSync;
  mailer: Mailer | undefined;
  now: number;
  baseUrl: string;
}): Promise<number> {
  const { db, mailer, now, baseUrl } = opts;
  if (!mailer) return 0;
  const rows = db
    .prepare(
      `SELECT id, email, install_platform FROM users
       WHERE install_reminder_sent_at IS NULL AND standalone_at IS NULL AND email IS NOT NULL
         AND created_at <= ? AND created_at > ?`,
    )
    .all(now - HOUR_MS, now - 24 * HOUR_MS) as Row[];
  let sent = 0;
  for (const row of rows) {
    if (!claimInstallReminder(db, row.id, now)) continue;
    try {
      await mailer.send(installReminderMessage(row.email, row.install_platform ?? "desktop", baseUrl));
      sent += 1;
    } catch {
      releaseInstallReminder(db, row.id);
    }
  }
  return sent;
}
