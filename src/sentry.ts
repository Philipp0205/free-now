import type { Event } from "@sentry/node";

const dsn = process.env.SENTRY_DSN?.trim();
const sentry = dsn ? await import("@sentry/node") : undefined;

if (dsn && sentry) {
  const options = {
    dsn,
    environment: process.env.SENTRY_ENVIRONMENT?.trim() || "production",
    tracesSampleRate: Number(process.env.SENTRY_TRACES_SAMPLE_RATE ?? "0"),
    sendDefaultPii: false,
    beforeSend: scrubSentryEvent,
  };
  sentry.init(options);
}

/** Removes request and event data that could contain private user content. */
export function scrubSentryEvent<T extends Event>(event: T): T {
  if (event.request) {
    event.request = event.request.method ? { method: event.request.method } : {};
  }
  if (event.user) {
    event.user = event.user.id ? { id: event.user.id } : undefined;
  }
  event.message = undefined;
  event.logentry = undefined;
  event.extra = undefined;
  event.contexts = undefined;
  event.breadcrumbs = [];
  for (const exception of event.exception?.values ?? []) exception.value = undefined;
  return event;
}

/** Captures unexpected request failures only when Sentry is configured. */
export function captureException(error: unknown): void {
  sentry?.captureException(error);
}
