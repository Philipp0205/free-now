import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import { UA, testEmail, useHangry } from "./harness.js";

// Fake people only. Screenshots go to test/ui/screenshots (gitignored).
const SHOT_DIR = path.resolve("test/ui/screenshots/whats-new-every-change");
const hangry = useHangry({ tz: "UTC" });

type Entry = { id: string; title: string; bullets: string[] };
const ENTRIES = JSON.parse(fs.readFileSync(path.resolve("public/whats-new.json"), "utf8")) as Entry[];

test("an unseen update opens despite the old two-day throttle", async () => {
  const host = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Hana" });
  await hangry.call("POST", "/api/circles", host.token, { name: "Update crew" });
  await hangry.call("POST", "/api/me/whats-new", host.token, { id: ENTRIES[1].id });

  const context = await hangry.browser.newContext();
  await context.addInitScript(({ token, seen }) => {
    localStorage.setItem("fn_token", token);
    localStorage.setItem("fn_install_later", String(Date.now()));
    localStorage.setItem("fn_whats_new_seen", seen);
    localStorage.setItem("fn_whats_new_shown_at", String(Date.now() - 60 * 60 * 1000));
  }, { token: host.token, seen: ENTRIES[1].id });

  try {
    const page = await context.newPage();
    await page.goto(hangry.baseUrl);
    const dialog = page.getByRole("dialog", { name: "What's new", exact: true });
    await dialog.waitFor();
    const entry = dialog.locator(".whats-new-entry");
    assert.equal(await entry.count(), 1);
    assert.equal(await entry.locator("h3").innerText(), ENTRIES[0].title);
    const bullets = entry.locator("li");
    assert.deepEqual(await bullets.allInnerTexts(), ENTRIES[0].bullets);
    for (let index = 0; index < ENTRIES[0].bullets.length; index += 1) {
      await bullets.nth(index).waitFor({ state: "visible" });
    }
  } finally {
    await context.close();
  }
});

test("the 360x640 popup shows every bullet for each of its five entries", { timeout: 90_000 }, async () => {
  const host = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Hana" });
  await hangry.call("POST", "/api/circles", host.token, { name: "Update crew" });
  await hangry.call("POST", "/api/me/whats-new", host.token, { id: ENTRIES[5].id });

  const context = await hangry.browser.newContext({
    viewport: { width: 360, height: 640 },
    isMobile: true,
    hasTouch: true,
    userAgent: UA,
  });
  await context.addInitScript((token) => {
    localStorage.setItem("fn_token", token);
    localStorage.setItem("fn_install_later", String(Date.now()));
    localStorage.setItem("fn_whats_new_seen", "");
  }, host.token);

  try {
    const page = await context.newPage();
    await page.goto(hangry.baseUrl);
    const dialog = page.getByRole("dialog", { name: "What's new", exact: true });
    await dialog.waitFor();
    const popupEntries = dialog.locator(".whats-new-entry");
    assert.equal(await popupEntries.count(), 5);
    for (let index = 0; index < 5; index += 1) {
      const item = popupEntries.nth(index);
      assert.equal(await item.locator("h3").innerText(), ENTRIES[index].title);
      const bullets = item.locator("li");
      assert.deepEqual(await bullets.allInnerTexts(), ENTRIES[index].bullets);
      for (let bullet = 0; bullet < ENTRIES[index].bullets.length; bullet += 1) {
        await bullets.nth(bullet).waitFor({ state: "visible" });
      }
    }
    const firstBullets = popupEntries.first().locator("li");
    for (let index = 0; index < ENTRIES[0].bullets.length; index += 1) {
      const box = await firstBullets.nth(index).boundingBox();
      assert.ok(box && box.y >= 0 && box.y + box.height <= 640, "the first entry's full bullets fit in the phone viewport");
    }

    fs.mkdirSync(SHOT_DIR, { recursive: true });
    await page.screenshot({ path: path.join(SHOT_DIR, "full-bullets-360x640.png") });
  } finally {
    await context.close();
  }
});
