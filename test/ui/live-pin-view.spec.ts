import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { skipWhatsNew } from "./whats-new-seen.js";
import { UA, dismissPaymentReminder, openEventsMap, useHangry } from "./harness.js";
import { testEmail } from "../http.js";

// Fake people only. Screenshots go to test/ui/screenshots (gitignored).
const SHOT_DIR = path.resolve("test/ui/screenshots/live-pin-view");
const PIN = { lat: 52.52, lng: 13.405 };
const FAR = { lat: 52.55, lng: 13.45 };
const hangry = useHangry();
const { call } = hangry;

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

/** Hana hosts a plan with a pin and has the Events map open on it. Bea is in the plan but not sharing yet. */
async function setup(label: string) {
  const host = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Hana" });
  const { circle } = await call("POST", "/api/circles", host.token, { name: `Pin view ${label}` });
  const bea = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Bea", code: circle.inviteCode });
  const { plan } = await call("POST", "/api/plans", host.token, {
    note: "Park picnic", place: "Mauerpark", lat: PIN.lat, lng: PIN.lng, precise: true,
  });
  await call("POST", `/api/plans/${plan.id}/reply`, bea.token, { reply: "in" });
  hangry.confirmEmails();
  const context = await hangry.browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, userAgent: UA });
  await skipWhatsNew(context);
  await context.addInitScript(([value, circleId]) => {
    localStorage.setItem("fn_install_later", String(Date.now()));
    localStorage.setItem("fn_installed", "1");
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_circle", circleId);
  }, [host.token, circle.id]);
  await context.route(/arcgisonline|tile\.openstreetmap|basemaps\.cartocdn|protomaps|\.pmtiles/, (route) => route.fulfill({ status: 204, body: "" }));
  const page = await context.newPage();
  await page.goto(hangry.baseUrl);
  await page.getByRole("heading", { name: "Now", exact: true, level: 1 }).waitFor();
  await dismissPaymentReminder(page);
  await openEventsMap(page);
  await page.locator(".leaflet-marker-icon.pin-plan").first().waitFor();
  return { page, bea, plan };
}

/** True when the centre of the element is inside the page viewport. */
async function onScreen(page: Page, selector: string): Promise<boolean> {
  const box = await page.locator(selector).boundingBox();
  const view = page.viewportSize()!;
  if (!box) return false;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  return x >= 0 && y >= 0 && x <= view.width && y <= view.height;
}

test("a friend who starts sharing after the map opened gets a pin that is on screen and can be tapped", { timeout: 120_000 }, async () => {
  const { page, bea, plan } = await setup("fit");
  try {
    assert.equal(await page.locator(".leaflet-marker-icon.pin-live").count(), 0);
    await shot(page, "before-share");
    await call("POST", `/api/plans/${plan.id}/live`, bea.token, FAR);
    await page.locator(".leaflet-marker-icon.pin-live").waitFor({ timeout: 15_000 });
    await page.waitForFunction(() => {
      const box = document.querySelector(".leaflet-marker-icon.pin-live")!.getBoundingClientRect();
      return box.x >= 0 && box.y >= 0 && box.right <= window.innerWidth && box.bottom <= window.innerHeight;
    }, null, { timeout: 5000 });
    assert.ok(await onScreen(page, ".leaflet-marker-icon.pin-live"), "the live pin is inside the viewport");
    assert.ok(await onScreen(page, ".leaflet-marker-icon.pin-plan"), "the plan pin stays on screen");
    await shot(page, "after-share");
    await page.locator(".leaflet-marker-icon.pin-live").click();
    await page.locator(".live-card").waitFor();
    assert.match(await page.locator(".live-card").innerText(), /Bea/);
    await shot(page, "live-card");
  } finally {
    await page.context().close();
  }
});

test("a map the user already zoomed is not pulled away when a live pin appears", { timeout: 120_000 }, async () => {
  const { page, bea, plan } = await setup("moved");
  try {
    await page.locator(".leaflet-control-zoom-in").click();
    await page.waitForTimeout(600);
    await shot(page, "zoomed-before-share");
    await call("POST", `/api/plans/${plan.id}/live`, bea.token, FAR);
    await page.locator(".leaflet-marker-icon.pin-live").waitFor({ state: "attached", timeout: 15_000 });
    await page.waitForTimeout(1500);
    assert.equal(await onScreen(page, ".leaflet-marker-icon.pin-live"), false, "the view stays where she put it");
    assert.ok(await onScreen(page, ".leaflet-marker-icon.pin-plan"), "the plan pin is still where it was");
    await shot(page, "zoomed-after-share");
  } finally {
    await page.context().close();
  }
});
