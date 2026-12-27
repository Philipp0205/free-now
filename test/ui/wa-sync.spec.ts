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
  test(`propose, approve, decline, revoke and stop WhatsApp sync (${name})`, { timeout: 180_000 }, async () => {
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
      const card = a.locator(".wa-card");
      await card.waitFor();
      assert.match((await card.textContent()) ?? "", /Alex wants to sync this chat with the WhatsApp group 'Dinner crew'\. Your messages are only sent if you approve\./);
      assert.match((await card.locator(".wa-card-who").textContent()) ?? "", /Alex/);
      assert.equal(await entry(a).count(), 0, "propose entry is gone while a link is active");
      await card.getByRole("button", { name: "Revoke" }).waitFor();
      await shot(a, "proposed");

      const b = await open(ben.token, social.id, desktop, scheme);
      pages.push(b);
      const bCard = b.locator(".wa-card");
      await bCard.waitFor();
      await bCard.getByRole("button", { name: "Decline" }).waitFor();
      await shot(b, "late-joiner");
      await bCard.getByRole("button", { name: "Approve" }).click();
      await bCard.getByText("You approved").waitFor();
      assert.match((await bCard.locator(".wa-card-who").textContent()) ?? "", /Alex, Ben/);
      await shot(b, "approved");

      const c = await open(cleo.token, social.id, desktop, scheme);
      pages.push(c);
      const cCard = c.locator(".wa-card");
      await cCard.getByRole("button", { name: "Decline" }).click();
      await cCard.getByText("You declined").waitFor();
      await cCard.getByRole("button", { name: "Approve" }).waitFor();
      assert.doesNotMatch((await cCard.locator(".wa-card-who").textContent()) ?? "", /Cleo/);
      await shot(c, "declined");

      await bCard.getByRole("button", { name: "Revoke" }).click();
      await bCard.getByText("You revoked").waitFor();
      await bCard.getByRole("button", { name: "Approve" }).waitFor();
      assert.doesNotMatch((await bCard.locator(".wa-card-who").textContent()) ?? "", /Ben/);
      await shot(b, "revoked");

      await card.getByRole("button", { name: "Stop sync" }).click();
      await card.waitFor({ state: "detached" });
      await entry(a).waitFor();
      await shot(a, "stopped");
    } finally {
      for (const page of pages) await page.context().close();
    }
  });
}
