import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import { openYouSection, SIZES, testEmail, UA, useHangry } from "./harness.js";
import { skipWhatsNew } from "./whats-new-seen.js";

const hangry = useHangry();
const shots = path.resolve("test/ui/screenshots/calendar-email-share");

for (const [width, height] of SIZES) {
  test(`share and revoke a calendar by email at ${width}`, async () => {
    const owner = await hangry.call("POST", "/api/auth/start", undefined, { name: "Hana", email: testEmail() });
    await hangry.call("POST", "/api/circles", owner.token, { name: "Friends" });
    const context = await hangry.browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, userAgent: UA });
    await skipWhatsNew(context);
    await context.addInitScript((token) => {
      localStorage.setItem("fn_token", token);
      localStorage.setItem("fn_install_later", String(Date.now()));
    }, owner.token);
    const page = await context.newPage();
    try {
      await page.goto(hangry.baseUrl);
      const later = page.locator(".sheet button.btn.ghost", { hasText: "Not now" });
      if (await later.waitFor({ timeout: 1500 }).then(() => true).catch(() => false)) await later.click();
      await openYouSection(page, "Availability & calendar");
      const panel = page.getByRole("region", { name: "Share calendar by email" });
      await panel.getByText("Not shared with anyone yet.").waitFor();
      await panel.getByLabel("Email address").fill("friend@example.test");
      await panel.getByRole("button", { name: "Send subscription link" }).click();
      await panel.getByText("Email sent.").waitFor();
      await panel.getByText("friend@example.test", { exact: true }).waitFor();
      const message = hangry.mail.findLast((mail) => mail.to === "friend@example.test")!;
      const url = message.text.match(/https?:\/\/\S+\/cal\/\S+\.ics/)?.[0];
      assert.ok(url);
      assert.equal((await fetch(url)).status, 200);
      fs.mkdirSync(shots, { recursive: true });
      await panel.scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(shots, `shared-${width}.png`), mask: [page.locator(".feed-url")] });
      await panel.getByRole("button", { name: "Revoke friend@example.test" }).click();
      await panel.getByText("Not shared with anyone yet.").waitFor();
      assert.equal((await fetch(url)).status, 404);
    } finally {
      await context.close();
    }
  });
}
