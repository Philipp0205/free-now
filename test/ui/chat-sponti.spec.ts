import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { SPONTI_LINES } from "../../src/chat/sponti.js";
import { skipWhatsNew } from "./whats-new-seen.js";
import { SIZES, UA, useHangry } from "./harness.js";
import { testEmail } from "../http.js";
// Fake people and lines only. Screenshots go to test/ui/screenshots (gitignored).
const shotsDir = path.resolve("test/ui/screenshots/sponti");
const hangry = useHangry({ tz: "UTC" });
const NAME = "Let friends know you're free now";

const learned: readonly string[] = SPONTI_LINES.learned;

async function openAs(token: string, circleId: string, width: number, height: number): Promise<Page> {
  const context = await hangry.browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, userAgent: UA });
  await skipWhatsNew(context);
  const page = await context.newPage();
  await page.goto(`${hangry.baseUrl}/robots.txt`);
  await page.evaluate(([value, circle]) => {
    localStorage.clear();
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_circle", circle);
    localStorage.setItem("fn_install_later", String(Date.now()));
  }, [token, circleId] as const);
  await page.goto(hangry.baseUrl);
  await page.getByRole("button", { name: NAME }).waitFor();
  return page;
}

/** Types "@spo", checks the picker offers Sponti with its taco face, and taps it. */
async function pickSponti(page: Page, shot: (name: string) => Promise<unknown>) {
  const input = page.locator("#chat-input");
  await input.click();
  await input.pressSequentially("@spo");
  const list = page.locator(".mention-list");
  await list.waitFor();
  assert.deepEqual(await list.locator(".mention-option").allTextContents(), ["🌮Sponti"]);
  await shot("picker");
  await list.locator(".mention-option", { hasText: "Sponti" }).tap();
  await list.waitFor({ state: "detached" });
  assert.equal(await input.inputValue(), "@Sponti ");
}

for (const [width, height] of SIZES) {
  test(`teach Sponti a line in chat, see it on Now with the author, and remove it at ${width}px`, { timeout: 120_000 }, async () => {
    const alex = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: `Alex${width} Rivera` });
    const { circle } = await hangry.call("POST", "/api/circles", alex.token, { name: `Sponti ${width}` });
    const page = await openAs(alex.token, circle.id, width, height);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    try {
      fs.mkdirSync(shotsDir, { recursive: true });
      const shot = (name: string) => page.screenshot({ path: path.join(shotsDir, `${name}-${width}.png`) });
      await page.locator(".tabbar").getByRole("button", { name: /^Chat/ }).click();
      const input = page.locator("#chat-input");
      await input.waitFor();

      await pickSponti(page, shot);
      await input.pressSequentially(`tacos are edible hugs ${width}`);
      await page.getByRole("button", { name: "Send" }).click();

      const reply = page.locator(".chat-msg.sponti");
      await reply.waitFor();
      assert.equal(await reply.count(), 1);
      assert.equal(await reply.locator("header strong").textContent(), "🌮 Sponti");
      assert.ok(learned.includes((await reply.locator("p").textContent()) ?? ""), "a line from the learned list");
      assert.equal(await reply.locator(".chat-react-btn, .chat-reply-btn, .text-btn").count(), 0, "nothing to react to, reply to or delete");
      assert.equal(await reply.locator("header strong").evaluate((node) => getComputedStyle(node).color), "rgb(192, 86, 10)");
      const box = await page.evaluate(() => ({ scroll: document.querySelector(".chat-log")!.scrollWidth, client: document.querySelector(".chat-log")!.clientWidth }));
      assert.ok(box.scroll <= box.client, "no sideways scroll");
      await input.blur();
      await shot("reply");

      // Back on Now after a reload, the taught line shows in the bubble with the author's first name.
      await page.reload();
      await page.getByRole("button", { name: NAME }).waitFor();
      const bubble = page.locator(".now-row .taco-bubble");
      await bubble.waitFor({ timeout: 5000 });
      const taught = `tacos are edible hugs ${width} \u2013 Alex${width}`;
      // The bubble always talks and a tap skips ahead, so tap through the rotation to the taught line.
      for (let i = 0; i < 24 && (await bubble.textContent()) !== taught; i++) await bubble.click();
      assert.equal(await bubble.textContent(), taught);
      await shot("bubble");

      // Tapping a line you taught offers Remove; removing it deletes it for the circle.
      await bubble.click();
      const remove = bubble.getByRole("button", { name: "Remove this line" });
      await remove.waitFor();
      await shot("remove");
      await remove.click();
      await page.waitForFunction((text) => !document.querySelector(".now-row .taco-bubble")?.textContent?.includes(text), taught);
      assert.equal(await bubble.getByRole("button", { name: "Remove this line" }).count(), 0);
      const me = await hangry.call("GET", "/api/me", alex.token);
      assert.deepEqual(me.spontiLines, []);
      assert.deepEqual(errors, []);
    } finally {
      await page.context().close();
    }
  });
}
