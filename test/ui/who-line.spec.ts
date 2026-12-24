import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { skipWhatsNew } from "./whats-new-seen.js";
import { UA, useHangry } from "./harness.js";
import { testEmail } from "../http.js";

// Fake people only. Screenshots go to test/ui/screenshots/home-polish (gitignored).
const SHOT_DIR = path.resolve("test/ui/screenshots/home-polish");
const hangry = useHangry({ tz: "UTC" });

async function open(token: string, width: number): Promise<Page> {
  const context = await hangry.browser.newContext({ viewport: { width, height: 760 }, isMobile: true, hasTouch: true, userAgent: UA });
  await skipWhatsNew(context);
  await context.addInitScript((value) => {
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_installed", "1");
    localStorage.setItem("fn_install_later", String(Date.now()));
  }, token);
  const page = await context.newPage();
  await page.goto(hangry.baseUrl);
  await page.locator(".home-chips").waitFor();
  return page;
}

test("with 8 people names stay off the card while the avatar stack and the people sheet retain everyone", { timeout: 240_000 }, async () => {
  const host = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Hana" });
  const { circle } = await hangry.call("POST", "/api/circles", host.token, { name: "Big crew" });
  const { plan } = await hangry.call("POST", "/api/plans", host.token, { note: "Long picnic", time: "13:00" });
  const names = ["Alexandra", "Bartholomew", "Cornelia", "Dominika", "Evangeline", "Ferdinand", "Gwendolyn", "Hieronymus", "Isadora"];
  for (const name of names) {
    const friend = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name, code: circle.inviteCode });
    await hangry.call("POST", `/api/plans/${plan.id}/reply`, friend.token, { reply: name === "Isadora" ? "maybe" : "in" });
  }
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  for (const width of [320, 390]) {
    const page = await open(host.token, width);
    try {
      const card = page.locator(`.card-plan[data-plan="${plan.id}"]`);
      assert.equal(await card.locator(".who-row").count(), 0);
      assert.equal(await card.getByText("Alexandra", { exact: true }).count(), 0, "joined names are not on the card");
      assert.ok(await card.locator(".avatars .avatar").count() > 1, "the stack keeps the host and joined people");
      await card.scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(SHOT_DIR, `who-line-${width}.png`) });
      await card.getByRole("button", { name: "Show people joining" }).click();
      const details = page.getByRole("dialog", { name: "People joining" });
      await details.waitFor();
      assert.ok((await details.locator(".guest-row").count()) >= 9, "the people sheet keeps one row per person");
      await page.keyboard.press("Escape");
      await details.waitFor({ state: "detached" });
    } finally {
      await page.context().close();
    }
  }
});
