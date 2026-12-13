import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { skipWhatsNew } from "./whats-new-seen.js";
import { UA, useHangry } from "./harness.js";
import { testEmail } from "../http.js";

// Fake people and messages only. Screenshots go to test/ui/screenshots (gitignored).
const shotsDir = path.resolve("test/ui/screenshots/chat-topic-scroll");
const hangry = useHangry({ tz: "UTC" });
const { call } = hangry;

const gap = () => {
  const log = document.querySelector(".chat-log") as HTMLElement;
  return log.scrollHeight - log.scrollTop - log.clientHeight;
};

test("circle chat opens at the very bottom with a topic card as the newest item", { timeout: 120_000 }, async () => {
  const alex = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Alex" });
  const circle = await call("POST", "/api/circles", alex.token, { name: "Friends" });
  hangry.confirmEmails();
  for (let i = 1; i <= 35; i++) await call("POST", "/api/circles/chat", alex.token, { text: `message number ${i}` });
  const ada = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Ada", code: circle.circle.inviteCode });
  hangry.confirmEmails();
  await call("POST", "/api/circles/chat/topics", ada.token, { title: "Weekend trip", text: "Where should we go?" });
  const topicId = await call("GET", "/api/circles/chat", alex.token).then((body: any) => body.chat.topics[0].id as string);
  await call("POST", `/api/topics/${topicId}/chat`, ada.token, { text: "Lisbon looks great to me" });
  fs.mkdirSync(shotsDir, { recursive: true });

  const context = await hangry.browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, userAgent: UA });
  await skipWhatsNew(context);
  await context.addInitScript((value) => {
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_install_later", String(Date.now()));
  }, alex.token);
  const page = await context.newPage();
  try {
    await page.goto(hangry.baseUrl);
    await page.locator(".tabbar").waitFor();
    await page.locator(".tabbar .tab", { hasText: "Chat" }).click();
    const card = page.locator(".topic-card", { hasText: "Weekend trip" });
    await card.waitFor();
    expect(await page.evaluate(gap)).toBeLessThanOrEqual(2);
    await page.screenshot({ path: path.join(shotsDir, "open.png") });

    await card.click();
    await expect(page.locator(".chat-head h1")).toHaveText("Weekend trip");
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await card.waitFor();
    expect(await page.evaluate(gap)).toBeLessThanOrEqual(2);
    await page.screenshot({ path: path.join(shotsDir, "back-from-topic.png") });

    const newTopic = page.locator(".chat-compose-actions .topic-new");
    const box = await newTopic.boundingBox();
    assert.ok(box && box.width >= 40 && box.height >= 40, "New topic is a 40px tap target in the composer actions");
    assert.equal(await page.locator(".chat-compose").evaluate((form) => form.previousElementSibling?.classList.contains("topic-new")), false);
  } finally {
    await context.close();
  }
});
