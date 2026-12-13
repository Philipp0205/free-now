import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { skipWhatsNew } from "./whats-new-seen.js";
import { SIZES, UA, useHangry } from "./harness.js";
import { testEmail } from "../http.js";

const SHOT_DIR = path.resolve("test/ui/screenshots/past-alerts");

const hangry = useHangry();
const { call } = hangry;

async function phone(width: number, height: number, token: string, circleId: string) {
  const context = await hangry.browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, userAgent: UA });
  await skipWhatsNew(context);
  await context.addInitScript(([value, circle]) => {
    if (sessionStorage.getItem("pa_seeded")) return;
    sessionStorage.setItem("pa_seeded", "1");
    localStorage.setItem("fn_install_later", String(Date.now()));
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_circle", circle);
  }, [token, circleId]);
  await context.route("https://*.tile.openstreetmap.org/**", (route) => route.fulfill({ status: 204, body: "" }));
  return context.newPage();
}

async function dismissInstall(page: Page) {
  const later = page.locator(".sheet button.btn.ghost", { hasText: "Not now" });
  if (await later.waitFor({ timeout: 1500 }).then(() => true).catch(() => false)) await later.click();
}

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  const size = page.viewportSize()!;
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}-${size.width}x${size.height}.png`) });
}

const bell = (page: Page) => page.locator(".screen-head .icon-btn[aria-label^='Alerts']");

for (const [width, height] of SIZES) {
  test(`at ${width}: Show earlier lists read and dismissed alerts, read-only, below new unread ones`, { timeout: 180_000 }, async () => {
    const finn = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Finn" });
    const circle = (await call("POST", "/api/circles", finn.token, { name: `Past ${width}` })).circle;
    const uma = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Uma", code: circle.inviteCode });
    for (const note of ["Alpha plan", "Bravo plan", "Charlie plan"]) await call("POST", `/api/plans?circle=${circle.id}`, finn.token, { note });

    const page = await phone(width, height, uma.token, circle.id);
    try {
      await page.goto(hangry.baseUrl);
      await dismissInstall(page);
      await bell(page).waitFor();
      await bell(page).click();
      await page.locator(".alert-card").nth(2).waitFor();

      // Dismiss one with its X, then mark the rest read.
      await page.locator(".alert-row", { hasText: "Alpha plan" }).locator(".alert-dismiss").click();
      await page.locator(".alert-row", { hasText: "Alpha plan" }).waitFor({ state: "detached" });
      await page.locator(".mark-all-read").click();
      await bell(page).locator(".badge").waitFor({ state: "detached", timeout: 10_000 });

      // Leave, add a new alert, reopen: only the new one is unread, and Show earlier is offered.
      await bell(page).click();
      await page.locator(".alert-card").first().waitFor({ state: "detached" });
      await call("POST", `/api/plans?circle=${circle.id}`, finn.token, { note: "Delta plan" });
      await page.reload();
      await dismissInstall(page);
      await bell(page).waitFor();
      await bell(page).click();
      await page.locator(".alert-card .unread").waitFor();
      assert.equal(await page.locator(".alert-card").count(), 1);
      assert.equal(await page.locator(".alert-earlier").count(), 0);
      await shot(page, "1-before-show-earlier");

      await page.locator("#show-earlier").click();
      await page.locator(".alert-earlier .alert-card").nth(2).waitFor();
      assert.equal(await page.locator("#show-earlier").count(), 0, "the button hides once the list is shown");
      const earlier = page.locator(".alert-earlier");
      assert.equal(await earlier.locator(".alert-card").count(), 3);
      const text = await earlier.innerText();
      assert.ok(text.includes("Alpha plan") && text.includes("Bravo plan") && text.includes("Charlie plan"), text);
      assert.ok(!text.includes("Delta plan"));
      assert.equal(await earlier.locator(".unread").count(), 0);
      assert.equal(await earlier.locator(".alert-dismiss").count(), 0);
      assert.equal(await earlier.locator(".alert-row").count(), 0);

      // The unread alert stays on top, with its dot and X.
      assert.ok((await page.locator(".alert-card").first().innerText()).includes("Delta plan"));
      assert.equal(await page.locator(".list .alert-row .unread").count(), 1);
      assert.equal(await page.locator(".list .alert-row .alert-dismiss").count(), 1);
      await shot(page, "2-earlier-shown");

      // The earlier list lives for the visit only.
      await bell(page).click();
      await page.locator(".alert-card").first().waitFor({ state: "detached" });
      await bell(page).click();
      await page.locator("#show-earlier").waitFor();
      assert.equal(await page.locator(".alert-earlier").count(), 0);
    } finally {
      await page.context().close();
    }
  });
}
