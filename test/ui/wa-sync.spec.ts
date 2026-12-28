import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { skipWhatsNew } from "./whats-new-seen.js";
import { UA as CHROME_UA, useHangry, waitForEventChat } from "./harness.js";
import { testEmail } from "../http.js";
// Fake people and groups only. Screenshots go to test/ui/screenshots (gitignored).
const shotsDir = path.resolve("test/ui/screenshots/wa-sync");
const hangry = useHangry({ tz: "UTC" });

const post = (pathname: string, body: unknown, token?: string) => hangry.call("POST", pathname, token, body);

async function open(token: string, socialId: string, desktop: boolean, scheme: "dark" | "light"): Promise<Page> {
  const context = await hangry.browser.newContext({
    viewport: desktop ? { width: 1280, height: 800 } : { width: 390, height: 844 },
    isMobile: !desktop,
    hasTouch: !desktop,
    userAgent: desktop ? undefined : CHROME_UA,
    colorScheme: scheme,
  });
  await skipWhatsNew(context);
  await context.addInitScript((value) => localStorage.setItem("fn_token", value), token);
  const page = await context.newPage();
  await page.goto(`${hangry.baseUrl}/?chat=social:${socialId}`);
  const later = page.locator(".sheet button.btn.ghost", { hasText: "Not now" });
  if (await later.waitFor({ timeout: 1500 }).then(() => true).catch(() => false)) await later.click();
  await waitForEventChat(page, "Dinner");
  return page;
}

for (const [name, desktop, scheme] of [["mobile-dark", false, "dark"], ["desktop-light", true, "light"]] as const) {
  test(`any member turns WhatsApp sync on and off with a permanent banner (${name})`, { timeout: 180_000 }, async () => {
    hangry.db.exec("DELETE FROM wa_links; DELETE FROM wa_groups");
    const alex = await post("/api/auth/start", { email: testEmail(), name: "Alex" });
    const circle = await post("/api/circles", { name: "Testers" }, alex.token);
    const ben = await post("/api/auth/start", { email: testEmail(), name: "Ben", code: circle.circle.inviteCode });
    const cleo = await post("/api/auth/start", { email: testEmail(), name: "Cleo", code: circle.circle.inviteCode });
    const social = (await post("/api/socials", { note: "Dinner" }, alex.token)).social;
    for (const guest of [ben, cleo]) await post(`/api/socials/${social.id}/reply`, { reply: "in" }, guest.token);
    fs.mkdirSync(shotsDir, { recursive: true });
    const shot = (page: Page, label: string) => page.screenshot({ path: path.join(shotsDir, `${label}-${name}.png`) });

    const pages: Page[] = [];
    try {
      const a = await open(alex.token, social.id, desktop, scheme);
      pages.push(a);
      const entry = (page: Page) => page.getByRole("button", { name: "WhatsApp sync", exact: true });
      assert.equal(await entry(a).count(), 0, "hidden while no groups are reported");

      hangry.db.prepare("INSERT INTO wa_groups (wa_group_id, name, updated_at) VALUES ('g1', 'Dinner crew', 1)").run();
      await a.goto(`${hangry.baseUrl}/?chat=social:${social.id}`);
      await waitForEventChat(a, "Dinner");
      await entry(a).click();
      const sheet = a.getByRole("dialog", { name: "Sync with WhatsApp" });
      await sheet.waitFor();
      await shot(a, "sheet");
      await sheet.getByRole("button", { name: "Dinner crew" }).click();
      const banner = a.locator(".wa-card");
      await banner.waitFor();
      const bannerText = "dieser chat wird in die whatsapp-gruppe Dinner crew gespiegelt";
      assert.equal((await banner.locator(".wa-card-text").textContent())?.trim(), bannerText);
      assert.equal(await banner.getByRole("button", { name: /close|dismiss|schließen/i }).count(), 0, "banner cannot be dismissed");
      assert.equal(await entry(a).count(), 0, "propose entry is gone while a link is active");
      await a.locator(".chat-system", { hasText: "Alex turned on WhatsApp sync with Dinner crew" }).waitFor();
      await shot(a, "on");

      const b = await open(ben.token, social.id, desktop, scheme);
      pages.push(b);
      const bBanner = b.locator(".wa-card");
      await bBanner.waitFor();
      assert.equal((await bBanner.locator(".wa-card-text").textContent())?.trim(), bannerText);
      assert.equal(await bBanner.getByRole("button", { name: /approve|decline|revoke/i }).count(), 0, "nobody approves individually");
      for (let i = 0; i < 40; i++) await post(`/api/socials/${social.id}/chat`, { text: `filler ${i}` }, cleo.token);
      await b.goto(`${hangry.baseUrl}/?chat=social:${social.id}`);
      await waitForEventChat(b, "Dinner");
      await b.locator("#chat-log").evaluate((node) => { node.scrollTop = 0; });
      assert.ok(await bBanner.isVisible(), "banner stays visible at the top of a scrolled chat");
      await b.locator("#chat-log").evaluate((node) => { node.scrollTop = node.scrollHeight; });
      assert.ok(await bBanner.isVisible(), "banner stays visible at the bottom too");
      await shot(b, "member");

      await bBanner.getByRole("button", { name: "Stop sync" }).click();
      await bBanner.waitFor({ state: "detached" });
      await b.locator(".chat-system", { hasText: "Ben turned off WhatsApp sync" }).waitFor();
      await entry(b).waitFor();
      await shot(b, "stopped");
      await banner.waitFor({ state: "detached" });
    } finally {
      for (const page of pages) await page.context().close();
    }
  });
}
