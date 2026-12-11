import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { skipWhatsNew } from "./whats-new-seen.js";
import { UA as CHROME_UA, useHangry, waitForEventChat } from "./harness.js";
import { testEmail } from "../http.js";
// Fake people only. Screenshots go to test/ui/screenshots (gitignored).
const shotsDir = path.resolve("test/ui/screenshots/chat-event-reactions");
const hangry = useHangry({ tz: "UTC" });
const VIEW = { width: 360, height: 640 };

for (const kind of ["plan", "social"] as const) {
  test(`a circle member who never replied reacts in a ${kind} chat, and it survives a reload`, { timeout: 150_000 }, async () => {
    const alex = await post("/api/auth/start", { email: testEmail(), name: "Alex" });
    const circle = await post("/api/circles", { name: "Testers" }, alex.token);
    const ada = await post("/api/auth/start", { email: testEmail(), name: "Ada", code: circle.circle.inviteCode });
    const made = await post(`/api/${kind}s`, { note: "Dinner" }, alex.token);
    const id = made[kind].id;
    await post(`/api/${kind}s/${id}/chat`, { text: "Who is hungry?" }, alex.token);
    fs.mkdirSync(shotsDir, { recursive: true });

    const page = await openEventChat(ada.token, `${kind}:${id}`);
    const bad: string[] = [];
    page.on("console", (message) => message.type() === "error" && bad.push(message.text()));
    page.on("response", (response) => response.status() === 403 && bad.push(`403 ${response.url()}`));
    try {
      const target = page.locator(".chat-msg", { hasText: "Who is hungry?" });
      await target.waitFor();
      await page.screenshot({ path: path.join(shotsDir, `${kind}-open.png`) });
      await longPress(page, target.locator("p"));
      const bar = target.locator(".react-bar");
      await bar.waitFor();
      await page.screenshot({ path: path.join(shotsDir, `${kind}-bar.png`) });
      await page.waitForTimeout(750);
      const toggled = page.waitForResponse((response) => response.url().includes("/reactions") && response.request().method() === "POST");
      await bar.getByRole("button", { name: "React 👍" }).tap();
      assert.equal((await toggled).status(), 200);
      const pill = target.locator('.react-pill[data-emoji="👍"]');
      await pill.waitFor();
      assert.equal(await pill.getAttribute("aria-pressed"), "true");
      await page.screenshot({ path: path.join(shotsDir, `${kind}-reacted.png`) });

      // The deep link is consumed on open, so a reload means opening the chat again.
      await page.context().close();
      const again = await openEventChat(ada.token, `${kind}:${id}`);
      again.on("console", (message) => message.type() === "error" && bad.push(message.text()));
      again.on("response", (response) => response.status() === 403 && bad.push(`403 ${response.url()}`));
      const saved = again.locator(".chat-msg", { hasText: "Who is hungry?" }).locator('.react-pill[data-emoji="👍"]');
      await saved.waitFor();
      assert.equal(await saved.getAttribute("aria-pressed"), "true");
      await again.screenshot({ path: path.join(shotsDir, `${kind}-reloaded.png`) });
      await again.context().close();
      assert.deepEqual(bad, [], "no 403 or console error");
    } finally {
      await page.context().close();
    }
  });
}

async function longPress(page: Page, locator: ReturnType<Page["locator"]>) {
  const box = await locator.boundingBox();
  assert.ok(box, "message is on screen");
  const point = { x: Math.round(box.x + 20), y: Math.round(box.y + box.height / 2) };
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
  await page.waitForTimeout(600);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
}

async function openEventChat(token: string, chat: string): Promise<Page> {
  const context = await hangry.browser.newContext({ viewport: VIEW, isMobile: true, hasTouch: true, userAgent: CHROME_UA, colorScheme: "dark" });
  await skipWhatsNew(context);
  await context.addInitScript((value) => localStorage.setItem("fn_token", value), token);
  const page = await context.newPage();
  await page.goto(`${hangry.baseUrl}/?chat=${encodeURIComponent(chat)}`);
  await dismissSheets(page);
  await waitForEventChat(page, "Dinner");
  return page;
}

/** A first-open sheet can cover the chat; close it with Not now when it shows. */
async function dismissSheets(page: Page) {
  const later = page.locator(".sheet button.btn.ghost", { hasText: "Not now" });
  if (await later.waitFor({ timeout: 1500 }).then(() => true).catch(() => false)) await later.click();
}

async function post(pathname: string, body: unknown, token?: string) {
  return hangry.call("POST", pathname, token, body);
}
