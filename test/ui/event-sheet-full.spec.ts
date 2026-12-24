import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { UA, testEmail, useHangry } from "./harness.js";
import { skipWhatsNew } from "./whats-new-seen.js";

// The people sheet opens as a bottom sheet with a close button, and the Now card has no Share. Fake people only.
// Screenshots go to test/ui/screenshots (gitignored).
const SHOT_DIR = path.resolve("test/ui/screenshots/event-sheet-full");
const hangry = useHangry({ tz: "UTC" });

const VIEWS = [
  { name: "phone", width: 390, height: 844, touch: true },
  { name: "desktop", width: 1440, height: 900, touch: false },
] as const;

async function seed() {
  const host = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Hana" });
  const circle = (await hangry.call("POST", "/api/circles", host.token, { name: "Full crew" })).circle;
  const friend = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Finn", code: circle.inviteCode });
  const date = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  const { plan } = await hangry.call("POST", "/api/plans", host.token, { note: "Short plan", date, time: "13:00" });
  hangry.confirmEmails();
  return { friend, plan };
}

async function open(token: string, view: (typeof VIEWS)[number], colorScheme: "dark" | "light") {
  const context = await hangry.browser.newContext({
    viewport: { width: view.width, height: view.height },
    colorScheme,
    ...(view.touch ? { isMobile: true, hasTouch: true, userAgent: UA } : {}),
  });
  await skipWhatsNew(context);
  await context.addInitScript((value) => {
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_installed", "1");
    localStorage.setItem("fn_install_later", String(Date.now()));
  }, token);
  const page = await context.newPage();
  await page.goto(hangry.baseUrl);
  await page.locator("nav.tabbar").waitFor();
  return page;
}

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

const panelBox = (page: Page) => page.getByRole("dialog", { name: "People joining" }).evaluate((node) => {
  const rect = node.getBoundingClientRect();
  return { top: rect.top, bottom: rect.bottom, width: rect.width, left: rect.left, radius: getComputedStyle(node).borderTopLeftRadius };
});

async function openDetails(page: Page, planId: string) {
  await page.locator(`.card-plan[data-plan="${planId}"] .card-body`).click();
  const dialog = page.getByRole("dialog", { name: "People joining" });
  await dialog.waitFor();
  await page.waitForTimeout(400);
  return dialog;
}

/** Pull the head down with the pointer, slowly, past the 72px close distance. */
async function dragHead(page: Page) {
  const box = (await page.locator(".phone .sheet .sheet-head h2").boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let step = 1; step <= 6; step += 1) {
    await page.mouse.move(x, y + (150 * step) / 6);
    await page.waitForTimeout(120);
  }
  await page.mouse.up();
}

for (const view of VIEWS) {
  for (const scheme of ["dark", "light"] as const) {
    test(`the people sheet opens as a bottom sheet with a close button, ${view.name} ${scheme}`, { timeout: 120_000 }, async () => {
      const { friend, plan } = await seed();
      const page = await open(friend.token, view, scheme);
      const tag = `${view.name}-${scheme}`;
      try {
        const card = page.locator(`.card-plan[data-plan="${plan.id}"]`);
        await card.waitFor();
        assert.equal(await card.locator(".card-share").count(), 0, `${tag}: no Share on the Now card`);
        assert.equal(await card.locator(".in-toggle").count(), 1, `${tag}: In stays`);
        await shot(page, `${tag}-now-card`);

        // Opens as a bottom sheet: not full screen, bottom edge on the window edge.
        const dialog = await openDetails(page, plan.id);
        const box = await panelBox(page);
        assert.ok(box.top > 1, `${tag}: not full screen, top ${box.top}`);
        assert.ok(Math.abs(box.bottom - view.height) <= 1, `${tag}: bottom ${box.bottom}`);
        assert.equal(await page.locator(".sheet-full").count(), 0, `${tag}: no full-screen sheet`);
        assert.equal(await dialog.locator("h2").innerText(), "People joining", `${tag}: head`);
        const close = dialog.getByRole("button", { name: "Close", exact: true });
        const closeBox = (await close.boundingBox())!;
        assert.ok(closeBox.width >= 44 && closeBox.height >= 44, `${tag}: 44px tap target`);
        await shot(page, `${tag}-details`);

        // The close button closes it.
        await close.click();
        await dialog.waitFor({ state: "detached" });

        // Back closes it and stays on Now.
        await openDetails(page, plan.id);
        await page.goBack();
        await dialog.waitFor({ state: "detached" });
        await card.waitFor();
        assert.equal(await page.locator("h1.screen-title").innerText(), "Now", `${tag}: still on Now`);

        // A pull down on the head closes it.
        await openDetails(page, plan.id);
        await dragHead(page);
        await dialog.waitFor({ state: "detached" });
        await card.waitFor();
      } finally {
        await page.context().close();
      }
    });
  }
}
