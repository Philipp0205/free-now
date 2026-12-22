import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { UA, useHangry, testEmail } from "./harness.js";
import { skipWhatsNew } from "./whats-new-seen.js";

const hangry = useHangry();

test("Joining hides quiet event activity and All reveals it on a phone", async () => {
  const host = await hangry.call("POST", "/api/auth/start", undefined, { name: "Finn", email: testEmail() });
  const circle = (await hangry.call("POST", "/api/circles", host.token, { name: "Friends" })).circle;
  const guest = await hangry.call("POST", "/api/auth/start", undefined, { name: "Uma", email: testEmail(), code: circle.inviteCode });
  const social = (await hangry.call("POST", "/api/socials", host.token, { note: "Pizza night" })).social;
  await hangry.call("POST", "/api/notifications/read", guest.token, {});
  await hangry.call("PATCH", `/api/socials/${social.id}`, host.token, { place: "Cafe" });
  hangry.confirmEmails();
  const context = await hangry.browser.newContext({ viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true, userAgent: UA });
  try {
    await skipWhatsNew(context);
    await context.addInitScript(([token, circleId]) => {
      localStorage.setItem("fn_token", token);
      localStorage.setItem("fn_circle", circleId);
      localStorage.setItem("fn_install_later", String(Date.now()));
    }, [guest.token, circle.id]);
    const page = await context.newPage();
    await page.goto(hangry.baseUrl);
    await page.locator(".screen-head button[aria-label^='Alerts']").first().click();
    const filters = page.getByRole("group", { name: "Alert filter" });
    await expect(filters.getByRole("button", { name: "Joining" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".alert-card", { hasText: "Pizza night" })).toHaveCount(0);
    await filters.getByRole("button", { name: "All", exact: true }).click();
    await expect(filters.getByRole("button", { name: "All", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".alert-card", { hasText: "Pizza night" })).toBeVisible();
    const dir = path.resolve("test/ui/screenshots/notification-joining");
    fs.mkdirSync(dir, { recursive: true });
    await page.screenshot({ path: path.join(dir, "all-360x640.png") });
    await filters.getByRole("button", { name: "Joining" }).click();
    await expect(page.locator(".alert-card", { hasText: "Pizza night" })).toHaveCount(0);
  } finally {
    await context.close();
  }
});
