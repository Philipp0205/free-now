import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import { skipWhatsNew } from "./whats-new-seen.js";
import { SIZES, testEmail, useHangry, waitForEventChat } from "./harness.js";

// Fake people only. Screenshots go to test/ui/screenshots (gitignored).
const shotsDir = path.resolve("test/ui/screenshots/event-change-lines");
const hangry = useHangry({ tz: "UTC" });

const dayFromNow = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

for (const [width, height] of SIZES) {
  test(`a time and place edit shows as one grey line in the plan chat at ${width}x${height}`, { timeout: 150_000 }, async () => {
    const alex = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Alex" });
    const circle = await hangry.call("POST", "/api/circles", alex.token, { name: "Testers" });
    const bea = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Bea", code: circle.circle.inviteCode });
    const made = await hangry.call("POST", "/api/plans", alex.token, { note: "Bouldering", date: dayFromNow(3), time: "18:00" });
    const id = made.plan.id;
    await hangry.call("PATCH", `/api/plans/${id}`, alex.token, { time: "19:30", place: "Lola's" });
    fs.mkdirSync(shotsDir, { recursive: true });

    const context = await hangry.browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true });
    await skipWhatsNew(context);
    await context.addInitScript((value) => localStorage.setItem("fn_token", value), bea.token);
    const page = await context.newPage();
    try {
      await page.goto(`${hangry.baseUrl}/?chat=plan:${id}`);
      await waitForEventChat(page, "Bouldering");
      const line = page.locator(".chat-system", { hasText: "Alex moved it to" });
      await line.waitFor();
      const later = page.locator(".sheet button.btn.ghost", { hasText: "Not now" });
      if (await later.waitFor({ timeout: 3000 }).then(() => true).catch(() => false)) await later.click();
      await page.waitForTimeout(1200);
      const text = (await line.textContent()) ?? "";
      assert.match(text, /^\s*Alex moved it to .* · 19:30 and changed the place to Lola's/);
      assert.equal(await page.locator(".chat-system", { hasText: "Alex moved it to" }).count(), 1);
      assert.ok(await line.isVisible());
      await page.screenshot({ path: path.join(shotsDir, `plan-chat-${width}x${height}.png`) });
    } finally {
      await context.close();
    }
  });
}
