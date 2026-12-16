import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import type { BrowserContext, CDPSession, Page } from "playwright-core";
import { flushChatNotices } from "../../src/chat/chat.js";
import type { PushPayload, PushSender, PushSubscription } from "../../src/app-kit/web-push.ts";
import { skipWhatsNew } from "./whats-new-seen.js";
import { UA, testEmail, useHangry } from "./harness.js";

const OUT_DIR = path.resolve("test/ui/screenshots/notif-batching");

type Sent = { subscription: PushSubscription; payload: PushPayload };
const sent: Sent[] = [];
const recorder: PushSender = {
  async send(subscription, payload) {
    sent.push({ subscription, payload });
  },
};

const hangry = useHangry({ push: recorder });
const { call } = hangry;

type Tray = Array<{ tag: string; body: string; data: { url?: string; tag?: string; count?: number } }>;

const PROFILES = [
  { name: "phone 390x844", options: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, userAgent: UA } },
  { name: "desktop 1280x800", options: { viewport: { width: 1280, height: 800 } } },
] as const;

/** Uma, her friend Finn and a third member Kai, all in one circle. */
async function seed() {
  const uma = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Uma" });
  const { circle } = await call("POST", "/api/circles", uma.token, { name: "Lunch club" });
  const finn = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Finn", code: circle.inviteCode });
  await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Kai", code: circle.inviteCode });
  return { uma, finn, circle };
}

/** A context for Uma with notifications granted, so the real service worker can show them. */
async function umaContext(profile: (typeof PROFILES)[number], token: string, circleId: string): Promise<BrowserContext> {
  const context = await hangry.browser.newContext({ ...profile.options });
  await context.grantPermissions(["notifications"], { origin: hangry.baseUrl });
  await skipWhatsNew(context);
  await context.addInitScript(([value, circle]) => {
    localStorage.setItem("fn_install_later", String(Date.now()));
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_circle", circle);
  }, [token, circleId]);
  await context.route("https://*.tile.openstreetmap.org/**", (route) => route.fulfill({ status: 204, body: "" }));
  return context;
}

/** Remembers the service worker registration id for the app origin, so pushes can be delivered to it. */
async function watchRegistration(context: BrowserContext, page: Page) {
  const cdp: CDPSession = await context.newCDPSession(page);
  const ids: string[] = [];
  cdp.on("ServiceWorker.workerRegistrationUpdated", (event) => {
    for (const registration of event.registrations) {
      if (registration.scopeURL.startsWith(hangry.baseUrl) && !ids.includes(registration.registrationId)) ids.push(registration.registrationId);
    }
  });
  await cdp.send("ServiceWorker.enable");
  return { cdp, ids };
}

/**
 * What the page sees in the notification tray, read through the registration the app registered.
 * Chrome replaces a same-tag notification in two steps, so the tray can read empty for a moment: wait for it to fill.
 */
async function tray(page: Page): Promise<Tray> {
  const read = () => page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    const list = await registration.getNotifications();
    return list.map((n) => ({ tag: n.tag, body: n.body, data: n.data }));
  });
  let list = await read();
  for (let i = 0; i < 40 && list.length === 0; i += 1) {
    await page.waitForTimeout(100);
    list = await read();
  }
  return list;
}

function saveTray(name: string, list: Tray) {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(path.join(OUT_DIR, `${name}.json`), JSON.stringify(list, null, 2));
}

/** The pushes recorded for Uma's fake endpoint since `from`. */
const pushesFor = (endpoint: string, from: number) => sent.slice(from).filter((item) => item.subscription.endpoint === endpoint).map((item) => item.payload);

/** Hands one recorded payload to the real worker and waits until its notification shows the expected body. */
async function deliver(page: Page, cdp: CDPSession, registrationId: string, payload: PushPayload, bodyStart: string) {
  await cdp.send("ServiceWorker.deliverPushMessage", { origin: hangry.baseUrl, registrationId, data: JSON.stringify(payload) });
  await expect.poll(async () => page.evaluate(async (start) => {
    const list = await (await navigator.serviceWorker.ready).getNotifications();
    return list.length > 0 && list.some((n) => n.body.startsWith(start));
  }, bodyStart), { timeout: 15_000 }).toBe(true);
}

for (const profile of PROFILES) {
  test(`a burst of chat messages ends as one counting notification (${profile.name})`, { timeout: 180_000 }, async () => {
    const { uma, finn, circle } = await seed();
    const endpoint = `https://push.example.test/${profile.name.split(" ")[0]}/${uma.user.id}`;
    const post = (text: string) => call("POST", `/api/circles/chat?circle=${circle.id}`, finn.token, { text });
    const context = await umaContext(profile, uma.token, circle.id);
    const page = await context.newPage();
    try {
      const { cdp, ids } = await watchRegistration(context, page);
      await page.goto(hangry.baseUrl);
      await page.locator("nav.tabbar").waitFor();
      await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
      for (let i = 0; i < 50 && ids.length === 0; i += 1) await page.waitForTimeout(100);
      assert.ok(ids.length > 0, "the real service worker registered for the app origin");
      const registrationId = ids[ids.length - 1];
      // The app page closes every delivered notification while it is in front (ak-tray.js), which is right
      // for users and wrong for this test. Read the tray from a plain same-origin page instead.
      await page.goto(`${hangry.baseUrl}/privacy`);

      await call("POST", "/api/push/subscribe", uma.token, { endpoint, keys: { p256dh: "fake-p256dh-key", auth: "fake-auth" } });
      const tag = (id: string) => `chat:${id}`;

      // Step 1: ten messages, one push, one notification.
      for (let i = 1; i <= 10; i += 1) await post(`msg ${i}`);
      const chatRow = hangry.db.prepare("SELECT id FROM chats WHERE circle_id = ? AND kind = 'circle'").get(circle.id) as { id: string };
      let from = sent.length;
      await flushChatNotices(true);
      let pushes = pushesFor(endpoint, from);
      assert.equal(pushes.length, 1, "ten messages are one push");
      assert.equal(pushes[0].count, 10);
      assert.equal(pushes[0].add, false);
      await deliver(page, cdp, registrationId, pushes[0], "10 new messages");
      let list = await tray(page);
      saveTray("tray-1-burst", list);
      assert.equal(list.length, 1);
      assert.equal(list[0].tag, tag(chatRow.id));
      assert.equal(list[0].body.split("\n")[0], "10 new messages");
      assert.equal(list[0].body.split("\n")[1], "Finn: msg 10");
      assert.equal(list[0].data.count, 10);

      // Step 2: three more, the same notification counts up.
      for (let i = 11; i <= 13; i += 1) await post(`msg ${i}`);
      from = sent.length;
      await flushChatNotices(true);
      pushes = pushesFor(endpoint, from);
      assert.equal(pushes.length, 1);
      assert.equal(pushes[0].add, true);
      await deliver(page, cdp, registrationId, pushes[0], "13 new messages");
      list = await tray(page);
      saveTray("tray-2-three-more", list);
      assert.equal(list.length, 1);
      assert.equal(list[0].tag, tag(chatRow.id));
      assert.equal(list[0].body.split("\n")[0], "13 new messages");
      assert.equal(list[0].body.split("\n")[1], "Finn: msg 13");
      assert.equal(list[0].data.count, 13);

      // Step 3: a mention reuses the tag, shows the mention and carries the count.
      from = sent.length;
      await post("lunch at noon @Uma?");
      pushes = pushesFor(endpoint, from);
      assert.equal(pushes.length, 1, "a mention is one immediate push");
      assert.equal(pushes[0].tag, tag(chatRow.id));
      await deliver(page, cdp, registrationId, pushes[0], "Finn mentioned you");
      list = await tray(page);
      saveTray("tray-3-mention", list);
      assert.equal(list.length, 1);
      assert.equal(list[0].tag, tag(chatRow.id));
      assert.ok(list[0].body.includes("mentioned you"), list[0].body);
      assert.equal(list[0].data.count, 13, "the running count is carried");

      // Step 4: Uma reads the chat, so the next message starts a new count.
      await page.goto(`${hangry.baseUrl}/?chat=circle`);
      await page.locator(".chat-msg", { hasText: "lunch at noon" }).waitFor();
      await page.goto(`${hangry.baseUrl}/privacy`);
      await post("msg after reading");
      from = sent.length;
      await flushChatNotices(true);
      pushes = pushesFor(endpoint, from);
      assert.equal(pushes.length, 1);
      assert.equal(pushes[0].add, false, "reading reset the cooldown");
      await deliver(page, cdp, registrationId, pushes[0], "Finn: msg after reading");
      list = await tray(page);
      saveTray("tray-4-after-reading", list);
      assert.equal(list.length, 1);
      assert.equal(list[0].tag, tag(chatRow.id));
      assert.equal(list[0].body, "Finn: msg after reading");
      assert.equal(list[0].data.count, 1);
    } finally {
      await context.close();
    }
  });
}
