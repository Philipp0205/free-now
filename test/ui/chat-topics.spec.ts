import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import type { Page } from "playwright-core";
import { skipWhatsNew } from "./whats-new-seen.js";
import { SIZES, UA, useHangry } from "./harness.js";
import { testEmail } from "../http.js";

// Fake people and messages only. Screenshots go to test/ui/screenshots (gitignored).
const shotsDir = path.resolve("test/ui/screenshots/chat-topics");
const hangry = useHangry({ tz: "UTC" });
const { call } = hangry;

async function openAs(token: string, width: number, height: number, errors: string[]): Promise<Page> {
  const context = await hangry.browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, userAgent: UA });
  await skipWhatsNew(context);
  await context.addInitScript((value) => {
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_install_later", String(Date.now()));
  }, token);
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(hangry.baseUrl);
  await page.locator(".tabbar").waitFor();
  return page;
}

for (const [width, height] of SIZES) {
  test(`circle chat topics: create, card, reply, follow, leave and deep link at ${width}x${height}`, { timeout: 180_000 }, async () => {
    const alex = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Alex" });
    const circle = await call("POST", "/api/circles", alex.token, { name: "Friends" });
    const ada = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Ada", code: circle.circle.inviteCode });
    hangry.confirmEmails();
    await call("POST", "/api/circles/chat", alex.token, { text: "hello everyone" });
    fs.mkdirSync(shotsDir, { recursive: true });
    const errors: string[] = [];
    const page = await openAs(ada.token, width, height, errors);
    const shot = (name: string) => page.screenshot({ path: path.join(shotsDir, `${name}-${width}.png`) });
    try {
      await page.locator(".tabbar .tab", { hasText: "Chat" }).click();
      await page.locator(".chat-screen").waitFor();
      await page.locator(".chat-msg", { hasText: "hello everyone" }).waitFor();

      const newTopic = page.locator(".chat-compose-actions").getByRole("button", { name: "New topic", exact: true });
      const box = await newTopic.boundingBox();
      assert.ok(box && box.height >= 40 && box.width >= 40, "the New topic action is at least 40px square");
      await newTopic.click();
      await page.locator("#topic-title").fill(`Trip ${width}`);
      await page.locator("#topic-text").fill("Where should we go?");
      await shot("sheet");
      await page.locator(".topic-post").click();

      await expect(page.locator(".chat-head h1")).toHaveText(`Trip ${width}`);
      await page.locator(".chat-msg", { hasText: "Where should we go?" }).waitFor();
      assert.equal(await page.locator(".chat-msg", { hasText: "hello everyone" }).count(), 0, "circle messages stay out of the topic");
      await page.locator("#chat-input").fill("Lisbon!");
      await page.locator(".chat-send").click();
      await page.locator(".chat-msg", { hasText: "Lisbon!" }).waitFor();
      await shot("topic");

      const follow = page.locator(".chat-follow");
      await expect(follow).toHaveAttribute("aria-pressed", "true");
      await follow.click();
      await expect(follow).toHaveAttribute("aria-pressed", "false");
      await expect(follow).toHaveText("Follow");
      await follow.click();
      await expect(follow).toHaveAttribute("aria-pressed", "true");
      await expect(follow).toHaveText("Leave");
      await follow.click();
      await expect(follow).toHaveAttribute("aria-pressed", "false");

      await page.getByRole("button", { name: "Back", exact: true }).click();
      const card = page.locator(".topic-card", { hasText: `Trip ${width}` });
      await card.waitFor();
      await expect(card).toContainText("1 reply");
      await expect(card).toContainText("Ada: Lisbon!");
      assert.equal(await page.locator(".chat-log .chat-msg", { hasText: "Lisbon!" }).count(), 0, "replies are not inline");
      await shot("card");

      await card.click();
      await expect(page.locator(".chat-head h1")).toHaveText(`Trip ${width}`);
      const topicId = await call("GET", "/api/circles/chat", ada.token).then((body: any) => body.chat.topics[0].id as string);
      await page.getByRole("button", { name: "Back", exact: true }).click();
      await page.locator(".topic-card").first().waitFor();
      await page.getByRole("button", { name: "Back", exact: true }).click();
      await page.locator(".chat-screen").waitFor({ state: "detached" });

      // What the worker posts to an open window on a push tap.
      await page.evaluate((url) => {
        navigator.serviceWorker.dispatchEvent(new MessageEvent("message", { data: { type: "open-url", url } }));
      }, `/?chat=circle&topic=${topicId}`);
      await expect(page.locator(".chat-head h1")).toHaveText(`Trip ${width}`);
      await shot("deep-link");
      assert.deepEqual(errors, []);
    } finally {
      await page.context().close();
    }
  });
}
