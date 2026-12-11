// Shared Web Push sender. The only kit file that may load a package: "web-push".
// Apps that use it add `web-push` to their own package.json (the kit has none).
// Import it directly: `import { createWebPushSender } from "./app-kit/web-push.ts"`.
// It is not re-exported from index.ts, so apps without push never need the package.
import { createRequire } from "node:module";

export type PushSubscription = {
  endpoint: string;
  p256dh: string;
  auth: string;
};

export type PushPayload = {
  title: string;
  body: string;
  url: string;
  tag: string;
  /** Delivery row id. The service worker acks with this and nothing else. */
  id?: string;
  /** Messages this push stands for (chat batches). The worker adds it to the running count. */
  count?: number;
  /** Latest message line, shown under the "N new messages" body. */
  preview?: string;
  /** True when this push continues an unread run, so the worker adds to the shown count. */
  add?: boolean;
};

export interface PushSender {
  send(subscription: PushSubscription, payload: PushPayload): Promise<void>;
}

export type VapidConfig = {
  subject: string;
  publicKey: string;
  privateKey: string;
  /** Seconds the push service keeps an undelivered message. Default 86400. */
  ttl?: number;
  urgency?: "high" | "normal" | "low";
};

/** The part of the `web-push` package the kit uses. Pass a fake in tests. */
export type WebPushLib = {
  setVapidDetails(subject: string, publicKey: string, privateKey: string): void;
  sendNotification(
    subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
    payload: string,
    options?: { TTL?: number; urgency?: "high" | "normal" | "low" },
  ): Promise<unknown>;
  generateVAPIDKeys(): { publicKey: string; privateKey: string };
};

function loadLib(lib?: WebPushLib): WebPushLib {
  if (lib) return lib;
  try {
    return createRequire(import.meta.url)("web-push") as WebPushLib;
  } catch {
    throw new Error('the "web-push" package is not installed: add web-push to the app\'s package.json');
  }
}

export function createWebPushSender(config: VapidConfig, lib?: WebPushLib): PushSender {
  const webpush = loadLib(lib);
  webpush.setVapidDetails(config.subject, config.publicKey, config.privateKey);
  const options = { TTL: config.ttl ?? 86400, urgency: config.urgency ?? "normal" };
  return {
    async send(subscription, payload) {
      await webpush.sendNotification(
        { endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
        JSON.stringify({
          title: payload.title,
          body: payload.body,
          url: payload.url,
          tag: payload.tag,
          ...(payload.id ? { id: payload.id } : {}),
          ...(payload.count ? { count: payload.count, add: payload.add === true } : {}),
          ...(payload.count && payload.preview ? { preview: payload.preview } : {}),
        }),
        options,
      );
    },
  };
}

export function createNoopPushSender(): PushSender {
  return {
    async send() {
      /* Web Push is not configured. */
    },
  };
}

export function generateVapidKeys(lib?: WebPushLib): { publicKey: string; privateKey: string } {
  return loadLib(lib).generateVAPIDKeys();
}
