import http from "node:http";
import { loadConfig } from "./config.js";
import { clearExpiredLocations, HISTORY_DAYS, openDb, sweep } from "./db.js";
import { createApp } from "./app.js";
import { createMailer } from "./accounts/mail.js";
import { sendInstallReminders } from "./accounts/install-reminder.js";
import { installGracefulShutdown } from "./app-kit/shutdown.ts";
import { syncCalendarFeeds } from "./calendar/freebusy.js";
import { startPmtilesFetch } from "./map/pmtiles-fetch.js";
import { createNoopPushSender, createWebPushSender } from "./app-kit/web-push.ts";
import { sweepOrphanPhotos } from "./social/event-photo.js";
import { scheduleMoments, sendDueMoments } from "./social/moment.js";
import { materializeRecurringPlans } from "./social/recurring-plans.js";
import { awardTacoPoints } from "./social/taco.js";
import { sendStartReminders } from "./push/remind.js";
import { addDays, isoDate } from "./lib/time.js";

const config = loadConfig();
const db = openDb(config.dbPath);
const push = config.vapid ? createWebPushSender({ ...config.vapid, ttl: 2 * 60 * 60, urgency: "high" }) : createNoopPushSender();
const mailer = createMailer(config);

function sweepNow(): void {
  const now = Date.now();
  const today = isoDate(now, config.tz);
  // Next occurrences first, so a finished repeating plan copies its pin before the sweep clears old ones.
  void materializeRecurringPlans({ db, push, config, now: () => Date.now() })
    .catch((error: unknown) => {
      console.error("recurring plans failed", error instanceof Error ? error.name : "unknown");
    })
    .finally(() => {
      awardTacoPoints(db, now, today);
      sweep(db, now, addDays(today, -HISTORY_DAYS), today);
      void sweepOrphanPhotos(db, config.eventPhotosDir);
    });
}

/** Picks today's Taco moments, then pushes the ones that are due. */
async function sendMoments(now: number): Promise<void> {
  try {
    scheduleMoments(db, now, config.tz);
    await sendDueMoments(db, push, now, config.tz);
  } catch (error) {
    console.error("taco moment failed", error instanceof Error ? error.message : error);
  }
}

function clearLocationsNow(): void {
  const now = Date.now();
  clearExpiredLocations(db, now, isoDate(now, config.tz));
  void sendStartReminders(db, push, now).catch((error: unknown) => {
    console.error("start reminder failed", error instanceof Error ? error.message : error);
  });
  void sendMoments(now);
  void sendInstallReminders({ db, mailer, now, baseUrl: config.publicBaseUrl ?? "https://imhangry.app" }).catch((error: unknown) => {
    console.error("install reminder failed", error instanceof Error ? error.name : "unknown");
  });
}

// Backfill taco points from whatever events exist now, then the first sweep.
awardTacoPoints(db, Date.now(), isoDate(Date.now(), config.tz));
sweepNow();
const sweepTimer = setInterval(sweepNow, 60 * 60 * 1000);
const locationTimer = setInterval(clearLocationsNow, 60 * 1000);
sweepTimer.unref?.();
locationTimer.unref?.();

// Calendar availability import: whoever is due, every 5 minutes, and once shortly after boot.
let calendarRunning = false;
function syncCalendarsNow(): void {
  if (calendarRunning) return;
  calendarRunning = true;
  void syncCalendarFeeds({ db, config, now: () => Date.now() })
    .catch((error: unknown) => {
      console.error("calendar sync failed", error instanceof Error ? error.name : "unknown");
    })
    .finally(() => {
      calendarRunning = false;
    });
}
const calendarTimer = setInterval(syncCalendarsNow, 5 * 60 * 1000);
const calendarBootTimer = setTimeout(syncCalendarsNow, 30 * 1000);
calendarTimer.unref?.();
calendarBootTimer.unref?.();

const server = http.createServer(
  createApp({
    db,
    push,
    config,
    now: () => Date.now(),
    mailer,
  }),
);

server.listen(config.port, "0.0.0.0", () => {
  console.log("Spontaco");
  console.log(`  listening   http://localhost:${config.port}`);
  console.log(`  database    ${config.dbPath}`);
  console.log(`  timezone    ${config.tz}`);
  console.log(`  socials     expire after ${Math.round(config.socialTtlMs / 60000)} minutes`);
  if (config.vapid) {
    console.log("  web push    enabled");
  } else {
    console.log("  web push    off (no VAPID keys) — in-app notifications still work");
  }
  if (config.publicBaseUrl) {
    console.log(`  public url  ${config.publicBaseUrl}`);
  }
  // Checks (and if needed downloads) the vector basemap without holding up requests.
  void startPmtilesFetch(config)?.catch(() => {});
});

installGracefulShutdown({
  server,
  onClose: () => {
    clearInterval(sweepTimer);
    clearInterval(locationTimer);
    clearInterval(calendarTimer);
    clearTimeout(calendarBootTimer);
    db.close();
  },
});
