import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { UA, openYou, testEmail, useHangry } from "./harness.js";
import { seedMeetups } from "./heat-seed.js";
import { skipWhatsNew } from "./whats-new-seen.js";

const hangry = useHangry({ tz: "UTC" });
const shots = path.resolve("test/ui/screenshots/taco-level-label");
const DAYTIME = "2026-12-22T14:00:00Z";

for (const scheme of ["light", "dark"] as const) {
  test(`home shows the current circle level next to the tummy bar in ${scheme}`, async () => {
    const ana = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Ana" });
    const circle = (await hangry.call("POST", "/api/circles", ana.token, { name: "Friends" })).circle;
    const code = (await hangry.call("GET", "/api/me", ana.token)).circle.inviteCode;
    const ids: string[] = [];
    for (const name of ["Bea", "Cy", "Dan"]) {
      ids.push((await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name, code })).user.id);
    }
    hangry.confirmEmails();
    const context = await hangry.browser.newContext({
      viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true, userAgent: UA,
      colorScheme: scheme, timezoneId: "UTC", reducedMotion: "reduce",
    });
    try {
      await skipWhatsNew(context);
      const page = await context.newPage();
      await page.clock.install({ time: new Date(DAYTIME) });
      await page.goto(`${hangry.baseUrl}/robots.txt`);
      await page.evaluate(({ token, id }) => {
        localStorage.setItem("fn_token", token);
        localStorage.setItem("fn_circle", id);
        localStorage.setItem("fn_installed", "1");
        localStorage.setItem("fn_install_later", String(Date.now()));
      }, { token: ana.token, id: circle.id });
      await page.goto(hangry.baseUrl);
      const label = page.locator(".taco-tummy-level");
      const meter = page.getByRole("meter", { name: "Taco tummy" });
      await expect(label).toHaveText("Lvl 0");
      await expect(meter).toHaveAttribute("aria-valuenow", "0");

      seedMeetups(hangry.db, circle.id, ids[0], ids.slice(1), 4);
      await page.reload();
      await expect(label).toHaveText("Lvl 3");
      await expect(page.locator(".orb.taco-shell")).toHaveAttribute("data-heat", "3");
      await openYou(page);
      await page.locator(".tabbar").getByRole("button", { name: "Now", exact: true }).click();
      await expect(label).toBeVisible();
      await expect(label).toHaveText("Lvl 3");
      const barBox = (await meter.boundingBox())!;
      const labelBox = (await label.boundingBox())!;
      assert.ok(labelBox.x >= barBox.x + barBox.width && labelBox.x - (barBox.x + barBox.width) <= 8);
      assert.ok(labelBox.x + labelBox.width <= 360);
      assert.ok(Math.abs((labelBox.y + labelBox.height / 2) - (barBox.y + barBox.height / 2)) <= 2);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      const contrast = await label.evaluate((node) => {
        const luminance = (color: string) => {
          const channels = color.match(/\d+/g)!.slice(0, 3).map((part) => {
            const value = Number(part) / 255;
            return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
          });
          return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
        };
        const foreground = luminance(getComputedStyle(node).color);
        const background = luminance(getComputedStyle(document.body).backgroundColor);
        return (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
      });
      assert.ok(contrast >= 4.5, `label contrast: ${contrast}`);
      fs.mkdirSync(shots, { recursive: true });
      await page.screenshot({ path: path.join(shots, `${scheme}.png`), animations: "disabled" });
      await page.setViewportSize({ width: 320, height: 568 });
      await expect(label).toBeVisible();
      const narrow = (await label.boundingBox())!;
      assert.ok(narrow.x + narrow.width <= 320);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    } finally {
      await context.close();
    }
  });
}
