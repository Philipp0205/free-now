import { expect, test } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { UA, useHangry, testEmail } from "./harness.js";
import { skipWhatsNew } from "./whats-new-seen.js";

const DAYTIME = "2026-06-01T14:00:00Z";
const hangry = useHangry({ tz: "UTC", now: () => Date.parse(DAYTIME) });

test("the card menu waits for a pending Maybe reply", async () => {
  const host = await hangry.call("POST", "/api/auth/start", undefined, { name: "Host", email: testEmail() });
  const circle = (await hangry.call("POST", "/api/circles", host.token, { name: "Friends" })).circle;
  const friend = await hangry.call("POST", "/api/auth/start", undefined, { name: "Friend", email: testEmail(), code: circle.inviteCode });
  const plan = (await hangry.call("POST", "/api/plans", host.token, { note: "Pizza night" })).plan;
  const context = await hangry.browser.newContext({ viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true, userAgent: UA });
  let release = () => {};
  const pending = new Promise<void>((resolve) => { release = resolve; });
  try {
    await skipWhatsNew(context);
    await context.addInitScript((token) => {
      localStorage.setItem("fn_token", token);
      localStorage.setItem("fn_install_later", String(Date.now()));
    }, friend.token);
    const page = await context.newPage();
    await page.clock.install({ time: new Date(DAYTIME) });
    await page.route(`**/api/plans/${plan.id}/reply`, async (route) => {
      await pending;
      await route.continue();
    });
    await page.goto(hangry.baseUrl);
    const more = page.locator(`.card-plan[data-plan="${plan.id}"] .card-more`);
    await more.click();
    await page.getByRole("menuitem", { name: "Maybe" }).click();
    await expect(more).toBeDisabled();
    release();
    await expect(more).toBeEnabled();
    await more.click();
    await expect(page.getByRole("menuitem", { name: "Maybe" })).toHaveClass(/(^|\s)on(\s|$)/);
    const dir = path.resolve("test/ui/screenshots/maybe-pending");
    fs.mkdirSync(dir, { recursive: true });
    await page.screenshot({ path: path.join(dir, "maybe-360x640.png"), animations: "disabled" });
  } finally {
    release();
    await context.close();
  }
});
