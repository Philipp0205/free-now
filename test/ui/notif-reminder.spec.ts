import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { skipWhatsNew } from "./whats-new-seen.js";
import { SIZES, UA, openYouSection, testEmail, useHangry } from "./harness.js";

const SHOT_DIR = path.resolve("test/ui/screenshots/notif-reminder");
const ENDPOINT = "https://push.example/fake-reminder";
const KEY = "hangry.pushReminderAt";
const DAY = 24 * 60 * 60 * 1000;

const hangry = useHangry({
  tz: "UTC",
  env: {
    VAPID_PUBLIC_KEY: "BFakePublicKeyForTestsOnly_abcdefghijklmnopqrstuvwxyz0123456789",
    VAPID_PRIVATE_KEY: "fake-private-key-for-tests",
  },
});

/** Headless Chrome cannot really subscribe. This fakes permission and the pushManager, kept in localStorage. */
const FAKE_PUSH = `(() => {
  const ENDPOINT = ${JSON.stringify(ENDPOINT)};
  const read = (key) => localStorage.getItem(key);
  function FakeNotification() {}
  Object.defineProperty(FakeNotification, "permission", { get: () => read("fake.permission") || "default" });
  FakeNotification.requestPermission = () => {
    localStorage.setItem("fake.permission", "granted");
    return Promise.resolve("granted");
  };
  Object.defineProperty(window, "Notification", { configurable: true, get: () => FakeNotification });
  const subscription = () => ({
    endpoint: ENDPOINT,
    toJSON: () => ({ endpoint: ENDPOINT, keys: { p256dh: "p", auth: "a" } }),
    unsubscribe: () => { localStorage.removeItem("fake.sub"); return Promise.resolve(true); },
  });
  const pushManager = {
    subscribe: () => {
      localStorage.setItem("fake.subscribed", String(Number(read("fake.subscribed") || 0) + 1));
      localStorage.setItem("fake.sub", "1");
      return Promise.resolve(subscription());
    },
    getSubscription: () => Promise.resolve(read("fake.sub") === "1" ? subscription() : null),
  };
  const sw = navigator.serviceWorker;
  if (sw) {
    Object.defineProperty(sw, "ready", { configurable: true, get: () => Promise.resolve({ pushManager }) });
    sw.register = () => Promise.resolve({ pushManager });
  }
})();`;

/** A browser with no Notification and no PushManager at all. */
const NO_PUSH = "delete window.Notification; delete window.PushManager;";

async function post(pathname: string, body: unknown, token?: string) {
  const response = await fetch(`${hangry.baseUrl}${pathname}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  if (response.status >= 400) throw new Error(`${pathname} -> ${response.status} ${text}`);
  return text ? JSON.parse(text) : null;
}

type Setup = {
  size?: readonly [number, number];
  scheme?: "dark" | "light";
  permission?: "default" | "granted" | "denied";
  subscribed?: boolean;
  noPush?: boolean;
  /** Written as the last dismissal, this many ms before the first load. */
  dismissedAgo?: number;
};

/** A signed-in phone with a circle. Installed, and the onboarding snooze set, so the banner is the only possible nag. */
async function phone(setup: Setup = {}) {
  const alex = await post("/api/auth/start", { email: testEmail(), name: "Alex" });
  const circle = await post("/api/circles", { name: "friends" }, alex.token);
  const bea = await post("/api/auth/start", { email: testEmail(), name: "Bea", code: circle.circle.inviteCode });
  if (setup.subscribed) await post("/api/push/subscribe", { endpoint: ENDPOINT, keys: { p256dh: "p", auth: "a" } }, bea.token);
  const [width, height] = setup.size ?? SIZES[1];
  const context = await hangry.browser.newContext({
    viewport: { width, height }, isMobile: true, hasTouch: true, userAgent: UA, colorScheme: setup.scheme ?? "dark",
  });
  await skipWhatsNew(context);
  await context.addInitScript((seed) => {
    localStorage.setItem("fn_token", seed.token);
    localStorage.setItem("fn_installed", "1");
    localStorage.setItem("fn_install_later", String(Date.now()));
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    if (seed.permission) localStorage.setItem("fake.permission", seed.permission);
    if (seed.subscribed) localStorage.setItem("fake.sub", "1");
    if (seed.dismissedAgo) localStorage.setItem(seed.key, String(Date.now() - seed.dismissedAgo));
  }, { token: bea.token, key: KEY, permission: setup.permission, subscribed: setup.subscribed, dismissedAgo: setup.dismissedAgo });
  await context.addInitScript(setup.noPush ? NO_PUSH : FAKE_PUSH);
  const page = await context.newPage();
  await page.goto(hangry.baseUrl);
  await page.getByRole("button", { name: "Share invite", exact: true }).waitFor();
  return { page, context, token: bea.token };
}

const banner = (page: Page) => page.locator(".push-reminder");

/** Gives the reminder check time to finish, then asserts the banner never appeared. */
async function assertQuiet(page: Page, why: string) {
  await page.waitForTimeout(2000);
  assert.equal(await banner(page).count(), 0, why);
}

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

const fakeCount = (page: Page, key: string) => page.evaluate((k) => Number(localStorage.getItem(k) || 0), key);

for (const [width, height] of SIZES) {
  test(`the banner shows on Now when notifications are off at ${width}x${height}`, { timeout: 90_000 }, async () => {
    const { page, context } = await phone({ size: [width, height] });
    try {
      await banner(page).waitFor();
      await banner(page).getByRole("button", { name: "Turn on", exact: true }).waitFor();
      await banner(page).getByRole("button", { name: "Not now", exact: true }).waitFor();
      const box = await banner(page).boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= width, "the banner fits the screen");
      await shot(page, `off-dark-${width}`);
      await page.emulateMedia({ colorScheme: "light" });
      await shot(page, `off-light-${width}`);
    } finally {
      await context.close();
    }
  });
}

test("the banner is hidden when notifications are already on", { timeout: 90_000 }, async () => {
  const { page, context } = await phone({ permission: "granted", subscribed: true });
  try {
    await assertQuiet(page, "subscribed and known to the server");
  } finally {
    await context.close();
  }
});

test("the banner is hidden when the browser blocked notifications", { timeout: 90_000 }, async () => {
  const { page, context } = await phone({ permission: "denied" });
  try {
    await assertQuiet(page, "permission denied");
  } finally {
    await context.close();
  }
});

test("the banner is hidden when push is not supported", { timeout: 90_000 }, async () => {
  const { page, context } = await phone({ noPush: true });
  try {
    await assertQuiet(page, "no Notification and no PushManager");
  } finally {
    await context.close();
  }
});

test("Not now hides it, a reload keeps it hidden, and it returns after a week", { timeout: 90_000 }, async () => {
  const { page, context } = await phone();
  try {
    await banner(page).waitFor();
    await banner(page).getByRole("button", { name: "Not now", exact: true }).click();
    await banner(page).waitFor({ state: "detached" });
    await page.reload();
    await page.getByRole("button", { name: "Share invite", exact: true }).waitFor();
    await assertQuiet(page, "still hidden within 7 days");
    await page.evaluate((args) => localStorage.setItem(args.key, String(Date.now() - args.ago)), { key: KEY, ago: 6 * DAY });
    await page.reload();
    await page.getByRole("button", { name: "Share invite", exact: true }).waitFor();
    await assertQuiet(page, "still hidden after 6 days");
    await page.evaluate((args) => localStorage.setItem(args.key, String(Date.now() - args.ago)), { key: KEY, ago: 8 * DAY });
    await page.reload();
    await banner(page).waitFor();
  } finally {
    await context.close();
  }
});

test("a dismissal written 8 days ago lets the banner show on first load", { timeout: 90_000 }, async () => {
  const { page, context } = await phone({ dismissedAgo: 8 * DAY });
  try {
    await banner(page).waitFor();
  } finally {
    await context.close();
  }
});

test("Turn on runs the existing subscribe flow and the banner goes away", { timeout: 90_000 }, async () => {
  const { page, context, token } = await phone();
  try {
    await banner(page).waitFor();
    await banner(page).getByRole("button", { name: "Turn on", exact: true }).click();
    await banner(page).waitFor({ state: "detached" });
    assert.equal(await fakeCount(page, "fake.subscribed"), 1);
    assert.equal((await post("/api/push/status", { endpoint: ENDPOINT }, token)).known, true);
    await page.locator(".toast").waitFor({ state: "detached", timeout: 6000 });
    await openYouSection(page, "Notifications");
    await page.locator("button.notif-row").getByText("On", { exact: true }).waitFor();
    await page.reload();
    await page.getByRole("button", { name: "Share invite", exact: true }).waitFor();
    await assertQuiet(page, "stays gone once on");
  } finally {
    await context.close();
  }
});

test("turning notifications off in the sheet starts the snooze, so no banner on the next load", { timeout: 90_000 }, async () => {
  const { page, context } = await phone({ permission: "granted", subscribed: true });
  try {
    await openYouSection(page, "Notifications");
    await page.locator("button.notif-row").click();
    const sheet = page.getByRole("dialog", { name: "Notifications" });
    await sheet.getByRole("button", { name: "Turn off notifications", exact: true }).click();
    await sheet.getByRole("button", { name: "Turn on notifications", exact: true }).waitFor();
    assert.ok(await page.evaluate((key) => localStorage.getItem(key), KEY), "the dismissal time is written");
    await page.reload();
    await page.getByRole("button", { name: "Share invite", exact: true }).waitFor();
    await assertQuiet(page, "no banner right after turning off");
  } finally {
    await context.close();
  }
});
