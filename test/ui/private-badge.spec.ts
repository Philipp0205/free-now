import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Locator, Page } from "playwright-core";
import { skipWhatsNew } from "./whats-new-seen.js";
import { SIZES, UA, dismissPaymentReminder, useHangry } from "./harness.js";
import { testEmail } from "../http.js";

// Fake people only. Screenshots go to test/ui/screenshots (gitignored).
const SHOT_DIR = path.resolve("test/ui/screenshots/private-badge");
const hangry = useHangry({ tz: "UTC" });
const { call } = hangry;

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}-w${page.viewportSize()!.width}.png`) });
}

const tomorrow = () => new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

/** Hana hosts a private social and plan for Bea and Cam, and a public plan; Bea posts a public social. */
async function seed() {
  const host = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Hana" });
  const { circle } = await call("POST", "/api/circles", host.token, { name: "Badge circle" });
  const bea = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Bea", code: circle.inviteCode });
  const cam = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Cam", code: circle.inviteCode });
  hangry.confirmEmails();
  const invitees = [bea.user.id, cam.user.id];
  await call("POST", "/api/socials", host.token, { note: "Secret walk", invitees });
  await call("POST", "/api/plans", host.token, { note: "Secret ramen", date: tomorrow(), time: "19:00", invitees });
  await call("POST", "/api/plans", host.token, { note: "Open picnic", date: tomorrow(), time: "12:00" });
  await call("POST", "/api/socials", bea.token, { note: "Open coffee" });
  return { host, circle };
}

async function phone(width: number, height: number, token: string, circleId: string, compact: boolean): Promise<Page> {
  const context = await hangry.browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, userAgent: UA });
  await skipWhatsNew(context);
  await context.addInitScript(([value, circle, wantCompact]) => {
    localStorage.setItem("fn_install_later", String(Date.now()));
    localStorage.setItem("fn_installed", "1");
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_circle", circle);
    if (wantCompact) localStorage.setItem("fn_compact_home", "1");
  }, [token, circleId, compact ? "1" : ""]);
  await context.route(/arcgisonline|tile\.openstreetmap|basemaps\.cartocdn|protomaps|\.pmtiles/, (route) => route.fulfill({ status: 204, body: "" }));
  const page = await context.newPage();
  await page.goto(hangry.baseUrl);
  await page.getByRole("heading", { name: "Now", exact: true, level: 1 }).waitFor();
  await dismissPaymentReminder(page);
  return page;
}

/** A visible badge reading Private with an aria-hidden lock svg, that fits the screen. */
async function assertBadge(scope: Locator, width: number) {
  const badge = scope.locator(".private-badge");
  await badge.first().waitFor();
  assert.equal(await badge.count(), 1);
  assert.equal(await badge.innerText(), "Private");
  assert.equal(await badge.locator("svg[aria-hidden='true']").count(), 1, "decorative lock");
  const box = await badge.boundingBox();
  assert.ok(box && box.x >= 0 && box.x + box.width <= width + 1, `badge fits ${width}`);
  assert.ok(box.height < 28, "badge is one line");
}

test("private events wear a lock badge on cards and compact rows, the people sheet names who it is with, public ones do not", { timeout: 240_000 }, async () => {
  const { host, circle } = await seed();
  for (const [width, height] of SIZES) {
    const page = await phone(width, height, host.token, circle.id, false);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    try {
      const social = page.locator("[data-social]", { hasText: "Secret walk" });
      const plan = page.locator(".card-plan", { hasText: "Secret ramen" });
      await assertBadge(social, width);
      await assertBadge(plan, width);
      assert.equal(await social.getByText("with Bea, Cam", { exact: true }).count(), 0);
      assert.equal(await plan.getByText("with Bea, Cam", { exact: true }).count(), 0);
      assert.equal(await page.locator(".card-plan", { hasText: "Open picnic" }).locator(".private-badge").count(), 0);
      assert.equal(await page.locator("[data-social]", { hasText: "Open coffee" }).locator(".private-badge").count(), 0);
      await plan.scrollIntoViewIfNeeded();
      await shot(page, "cards");

      await plan.getByRole("button", { name: "Show people joining" }).click();
      const details = page.getByRole("dialog", { name: "People joining" });
      assert.equal(await details.locator(".private-badge").count(), 0, "the badge stays on the card");
      await details.getByText("with Bea, Cam", { exact: true }).waitFor();
      await details.locator(".sheet-close").click();
      await social.getByRole("button", { name: "Show people joining" }).click();
      await details.getByText("with Bea, Cam", { exact: true }).waitFor();
      await shot(page, "details");

      assert.deepEqual(errors, []);
    } finally {
      await page.context().close();
    }
    const compact = await phone(width, height, host.token, circle.id, true);
    try {
      await assertBadge(compact.locator(".compact-row", { hasText: "Secret ramen" }), width);
      await assertBadge(compact.locator(".compact-row", { hasText: "Secret walk" }), width);
      assert.equal(await compact.locator(".compact-row", { hasText: "Open picnic" }).locator(".private-badge").count(), 0);
      await shot(compact, "compact");
    } finally {
      await compact.context().close();
    }
  }
});
