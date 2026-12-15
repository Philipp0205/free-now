import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { skipWhatsNew } from "./whats-new-seen.js";
import { SIZES, UA, useHangry } from "./harness.js";
import { testEmail } from "../http.js";

// Fake people and messages only. Screenshots go to test/ui/screenshots (gitignored).
const shotsDir = path.resolve("test/ui/screenshots/chat-threads-inline");
const hangry = useHangry({ tz: "UTC" });
const { call } = hangry;
const pause = () => new Promise((resolve) => setTimeout(resolve, 20));

for (const [width, height] of SIZES) {
  test(`topics sit inline at their start time and the Topics list opens them at ${width}x${height}`, { timeout: 180_000 }, async () => {
    const alex = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Alex" });
    const circle = await call("POST", "/api/circles", alex.token, { name: "Friends" });
    const ada = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Ada", code: circle.circle.inviteCode });
    hangry.confirmEmails();
    await call("POST", "/api/circles/chat", alex.token, { text: "first message" });
    await pause();
    await call("POST", "/api/circles/chat/topics", ada.token, { title: `Early topic ${width}`, text: "Opening post" });
    await pause();
    await call("POST", "/api/circles/chat", alex.token, { text: "second message" });
    await pause();
    await call("POST", "/api/circles/chat", alex.token, { text: "third message" });
    await pause();
    await call("POST", "/api/circles/chat/topics", alex.token, { title: `Late topic ${width}`, text: "Another post" });
    fs.mkdirSync(shotsDir, { recursive: true });

    const context = await hangry.browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, userAgent: UA });
    await skipWhatsNew(context);
    await context.addInitScript((value) => {
      localStorage.setItem("fn_token", value);
      localStorage.setItem("fn_install_later", String(Date.now()));
    }, ada.token);
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    try {
      await page.goto(hangry.baseUrl);
      await page.locator(".tabbar").waitFor();
      await page.locator(".tabbar .tab", { hasText: "Chat" }).click();
      await page.locator(".topic-card", { hasText: `Late topic ${width}` }).waitFor();

      const order = await page.locator(".chat-log").evaluate((log) => [...log.querySelectorAll(".chat-msg, .topic-card")].map((node) => node.textContent || ""));
      const at = (text: string) => order.findIndex((line) => line.includes(text));
      assert.ok(at("first message") < at(`Early topic ${width}`), "early topic is after the message before it");
      assert.ok(at(`Early topic ${width}`) < at("second message"), "early topic is above later messages");
      assert.ok(at("third message") < at(`Late topic ${width}`), "late topic is after the newest message");
      assert.equal(await page.locator(".topic-cards").count(), 0, "no topic block at the end");
      await expect(page.locator(".topic-card", { hasText: `Early topic ${width}` })).toContainText("Started by Ada");
      await page.screenshot({ path: path.join(shotsDir, `inline-${width}.png`) });

      const button = page.locator(".chat-topics-btn");
      await expect(button).toContainText("2");
      await expect(button).toHaveAttribute("aria-label", /^Topics, 2/);
      const title = await page.locator(".chat-head h1").evaluate((h) => ({ text: h.textContent, clipped: h.scrollWidth > h.clientWidth }));
      assert.equal(title.text, "Circle chat");
      assert.equal(title.clipped, false, "title is not truncated");
      await button.click();
      const list = page.locator(".topic-list-sheet");
      await list.waitFor();
      await expect(list.locator(".topic-card").first()).toContainText(`Late topic ${width}`);
      await page.screenshot({ path: path.join(shotsDir, `list-${width}.png`) });
      await page.keyboard.press("Escape");
      await list.waitFor({ state: "detached" });

      await button.click();
      await list.locator(".topic-card", { hasText: `Early topic ${width}` }).click();
      await expect(page.locator(".chat-head h1")).toHaveText(`Early topic ${width}`);
      await page.locator("#chat-input").fill("A reply");
      await page.locator(".chat-send").click();
      await page.locator(".chat-msg", { hasText: "A reply" }).waitFor();

      await page.getByRole("button", { name: "Back", exact: true }).click();
      const early = page.locator(".topic-card", { hasText: `Early topic ${width}` });
      await expect(early).toContainText("1 reply");
      await expect(page.locator(".topic-list-sheet")).toHaveCount(0);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });
}
