import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { dismissPaymentReminder, UA, useHangry } from "./harness.js";
import { skipWhatsNew } from "./whats-new-seen.js";
import { testEmail } from "../http.js";

const hangry = useHangry({ tz: "UTC" });

for (const kind of ["plan", "social"] as const) {
  test(`a host brings guests to their ${kind}`, async () => {
    const host = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Host" });
    await hangry.call("POST", "/api/circles", host.token, { name: "Friends" });
    const created = await hangry.call("POST", `/api/${kind}s`, host.token, { note: `Host ${kind}` });
    const context = await hangry.browser.newContext({ viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true, userAgent: UA });
    await skipWhatsNew(context);
    await context.addInitScript((token) => {
      localStorage.setItem("fn_token", token);
      localStorage.setItem("fn_installed", "1");
      localStorage.setItem("fn_install_later", String(Date.now()));
    }, host.token);
    const page = await context.newPage();
    try {
      await page.goto(hangry.baseUrl);
      await dismissPaymentReminder(page);
      const card = page.locator(`.card[data-${kind}="${created[kind].id}"]`);
      await card.getByRole("button", { name: "Open details" }).click();
      const details = page.getByRole("dialog", { name: "Details" });
      await details.getByLabel("Bringing guests").selectOption("2");
      await expect(details.locator(".members-heading .members-count")).toHaveText("3 coming");
      await expect(details.getByLabel("Bringing guests")).toHaveValue("2");
      const dir = path.resolve("test/ui/screenshots/rsvp-guests");
      fs.mkdirSync(dir, { recursive: true });
      await details.screenshot({ path: path.join(dir, `host-${kind}-details.png`), animations: "disabled" });
      await page.keyboard.press("Escape");
      await expect(card.getByLabel("2 guests of Host")).toHaveText("+2 guests");
      await expect(card.getByLabel("2 guests of Host")).toBeVisible();
      await expect(card.getByText("3 coming", { exact: true })).toHaveCount(0);
      await card.screenshot({ path: path.join(dir, `host-${kind}-card.png`), animations: "disabled" });
      await page.locator("#home-layout-compact").click();
      await expect(page.locator(`.compact-row[data-${kind}="${created[kind].id}"] .compact-more`)).toHaveText("+2");
    } finally {
      await context.close();
    }
  });
}

test("a member brings guests, then switches to maybe", async () => {
  const host = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Host" });
  const { circle } = await hangry.call("POST", "/api/circles", host.token, { name: "Friends" });
  const member = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Alex", code: circle.inviteCode });
  const { plan } = await hangry.call("POST", "/api/plans", host.token, { note: "Dinner" });
  const context = await hangry.browser.newContext({ viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true, userAgent: UA });
  await skipWhatsNew(context);
  await context.addInitScript((token) => {
    localStorage.setItem("fn_token", token);
    localStorage.setItem("fn_installed", "1");
    localStorage.setItem("fn_install_later", String(Date.now()));
  }, member.token);
  const page = await context.newPage();
  try {
    await page.goto(hangry.baseUrl);
    await dismissPaymentReminder(page);
    const card = page.locator(`.card-plan[data-plan="${plan.id}"]`);
    await card.getByRole("button", { name: "Open details" }).click();
    const details = page.getByRole("dialog", { name: "Details" });
    await expect(details.locator(".members-heading .members-count")).toHaveText("1 coming");
    await expect(details.getByLabel("Bringing guests")).toHaveCount(0);
    await details.locator(".in-toggle").click();
    await details.getByLabel("Bringing guests").selectOption("2");
    await expect(details.locator(".members-heading .members-count")).toHaveText("4 coming");
    await expect(details.getByText("4 coming", { exact: true })).toHaveCount(1);
    const dir = path.resolve("test/ui/screenshots/rsvp-guests");
    fs.mkdirSync(dir, { recursive: true });
    await details.screenshot({ path: path.join(dir, "details.png"), animations: "disabled" });
    await page.keyboard.press("Escape");
    await expect(details).toBeHidden();
    await page.waitForTimeout(600);
    await expect(card.getByLabel("2 guests of Alex")).toBeVisible();
    await expect(card.getByText("4 coming", { exact: true })).toHaveCount(0);
    await card.screenshot({ path: path.join(dir, "card.png"), animations: "disabled" });
    await page.locator("#home-layout-compact").click();
    const row = page.locator(`.compact-row[data-plan="${plan.id}"]`);
    await expect(row.locator(".compact-more")).toHaveText("+2");
    await row.click();
    await expect(details.locator(".members-heading .members-count")).toHaveText("4 coming");
    await details.locator(".maybe-toggle").click();
    await expect(details.getByLabel("Bringing guests")).toHaveCount(0);
    await expect(details.locator(".members-heading .members-count")).toHaveText("1 coming");
    await page.keyboard.press("Escape");
    await expect(details).toBeHidden();
    await expect(row.locator(".compact-more")).toHaveCount(0);
    await page.locator("#home-layout-cards").click();
    await expect(card.getByLabel("2 guests of Alex")).toHaveCount(0);
    await expect(card.getByText("4 coming", { exact: true })).toHaveCount(0);
  } finally {
    await context.close();
  }
});
