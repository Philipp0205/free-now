import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Locator, Page } from "playwright-core";
import { skipWhatsNew } from "./whats-new-seen.js";
import { UA as CHROME_UA, openEventsMap, useHangry } from "./harness.js";
import { testEmail } from "../http.js";
const SHOT_DIR = process.env.HANG_SHOT_DIR || "/workspace/hangry-shots/waiting-tap/after";
const SIZES: Array<[number, number]> = [[360, 740], [390, 844]];

const hangry = useHangry({ tz: "UTC" });

function shot(name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  return path.join(SHOT_DIR, name);
}

async function call(method: string, urlPath: string, token?: string, body?: Record<string, unknown>) {
  const res = await fetch(`${hangry.baseUrl}${urlPath}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  assert.ok(res.ok, `${method} ${urlPath} -> ${res.status} ${text}`);
  if (res.status === 204 || !text) return {};
  return JSON.parse(text);
}

async function people() {
  const host = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Hana" });
  const { circle } = await call("POST", "/api/circles", host.token, { name: "Friends" });
  const friend = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Finn", code: circle.inviteCode });
  return { host, friend, circle };
}

async function phone(width: number, height: number, colorScheme: "light" | "dark" = "light") {
  const context = await hangry.browser.newContext({
    viewport: { width, height },
    isMobile: true,
    hasTouch: true,
    userAgent: CHROME_UA,
    colorScheme,
  });
  await skipWhatsNew(context);
  await context.route("https://*.tile.openstreetmap.org/**", (route) => route.fulfill({ status: 204, body: "" }));
  return context.newPage();
}

async function asUser(page: Page, token: string) {
  // Taps are aimed at fixed positions, so run without the "Confirm your email" banner that a fresh address shows.
  hangry.confirmEmails();
  await page.goto(`${hangry.baseUrl}/robots.txt`);
  await page.evaluate((value) => {
    localStorage.clear();
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_install_later", String(Date.now()));
  }, token);
}

async function dismiss(page: Page) {
  const later = page.locator(".sheet button.btn.ghost", { hasText: "Not now" });
  if (await later.waitFor({ timeout: 1500 }).then(() => true).catch(() => false)) await later.click();
}

async function onMap(page: Page) {
  const mapTab = page.locator(".tabbar .tab[aria-label='Events']");
  const current = await mapTab.getAttribute("aria-current");
  return current === "page" || (await page.locator(".map-screen").count()) > 0;
}

async function box(locator: Locator) {
  const b = await locator.boundingBox();
  assert.ok(b, "element has a box");
  return b;
}

test("an empty plan card has no names row; its body opens the people sheet and its place still opens the map", { timeout: 180_000 }, async () => {
  const { host } = await people();
  await call("POST", "/api/plans", host.token, {
    note: "Rooftop drinks",
    time: "19:30",
    place: "Secret Garden Bar",
    lat: 52.5,
    lng: 13.42,
  });

  for (const [width, height] of SIZES) {
    for (const scheme of ["light", "dark"] as const) {
      const page = await phone(width, height, scheme);
      try {
        await asUser(page, host.token);
        await page.goto(hangry.baseUrl);
        await dismiss(page);
        const card = page.locator(".card-plan", { hasText: "Rooftop drinks" });
        assert.equal(await card.locator(".who-row").count(), 0);
        // The page follows the OS; the card is art and stays dark either way.
        assert.equal(
          await page.evaluate(() => getComputedStyle(document.body).backgroundColor),
          scheme === "dark" ? "rgb(0, 0, 0)" : "rgb(255, 255, 255)",
          `${scheme} OS: body follows the OS`,
        );
        await page.screenshot({ path: shot(`card-${scheme}-w${width}.png`) });
        if (scheme === "light") {
          await card.getByRole("button", { name: "Show people joining" }).tap();
          const details = page.getByRole("dialog", { name: "People joining" });
          await details.waitFor();
          assert.equal(await onMap(page), false);
          await page.keyboard.press("Escape");
          await details.waitFor({ state: "detached" });
          await card.locator("button.place-line").click();
          await page.locator(".map-screen").waitFor();
          assert.equal(await onMap(page), true, "place line still opens the map");
        }
      } finally {
        await page.context().close();
      }
    }
  }
});

test("an empty free-now card has no names row; its body opens the people sheet and its place still opens the map", { timeout: 180_000 }, async () => {
  const { friend } = await people();
  await call("POST", "/api/socials", friend.token, { note: "Coffee", place: "Schlossplatz", lat: 48.7784, lng: 9.18 });

  for (const [width, height] of SIZES) {
    const page = await phone(width, height);
    try {
      await asUser(page, friend.token);
      await page.goto(hangry.baseUrl);
      await dismiss(page);
      const card = page.locator(".card-now", { hasText: "Coffee" });
      assert.equal(await card.locator(".who-row").count(), 0);
      await page.screenshot({ path: shot(`social-light-w${width}.png`) });
      await card.getByRole("button", { name: "Show people joining" }).tap();
      const details = page.getByRole("dialog", { name: "People joining" });
      await details.waitFor();
      assert.equal(await onMap(page), false);
      await page.keyboard.press("Escape");
      await details.waitFor({ state: "detached" });
      await card.locator("button.place-line").click();
      await page.locator(".map-screen").waitFor();
      assert.equal(await onMap(page), true, "place line still opens the map");
    } finally {
      await page.context().close();
    }
  }
});

test("with people in, the card keeps avatars but leaves the names to the people sheet", { timeout: 90_000 }, async () => {
  const { host, friend } = await people();
  const { plan } = await call("POST", "/api/plans", host.token, {
    note: "Board games",
    time: "18:00",
    place: "Spielwiese",
    lat: 52.51,
    lng: 13.41,
  });
  await call("POST", `/api/plans/${plan.id}/reply`, friend.token, { reply: "in" });

  const page = await phone(360, 740);
  try {
    await asUser(page, host.token);
    await page.goto(hangry.baseUrl);
    await dismiss(page);
    const card = page.locator(".card-plan", { hasText: "Board games" });
    assert.equal(await card.locator(".who-row").count(), 0);
    assert.equal(await card.locator(".avatars .avatar").count(), 2);
    await page.screenshot({ path: shot("card-with-people-w360.png") });
    await card.getByRole("button", { name: "Show people joining" }).tap();
    const details = page.getByRole("dialog", { name: "People joining" });
    await details.waitFor();
    await details.getByRole("button", { name: "Remove Finn" }).waitFor();
    assert.equal(await onMap(page), false);
  } finally {
    await page.context().close();
  }
});

test("list cards have no names row and map card who row still opens the people sheet", { timeout: 120_000 }, async () => {
  const { host, friend } = await people();
  await call("POST", "/api/socials", host.token, { note: "Ramen", place: "Schlossplatz", lat: 48.7784, lng: 9.18 });

  for (const [width, height] of [[320, 568], [412, 915]] as Array<[number, number]>) {
    const page = await phone(width, height);
    try {
      await asUser(page, friend.token);
      await page.goto(hangry.baseUrl);
      await dismiss(page);
      const card = page.locator(".card-now", { hasText: "Ramen" });
      assert.equal(await card.locator(".who-row").count(), 0);
      await card.scrollIntoViewIfNeeded();
      await page.screenshot({ path: shot(`social-light-w${width}.png`) });

      await openEventsMap(page);
      const pin = page.locator(".leaflet-marker-icon.pin").first();
      await pin.waitFor({ timeout: 10_000 });
      await page.waitForTimeout(400);
      await pin.click();
      const mapCard = page.locator(".map-card");
      const who = mapCard.locator(".who-row", { hasText: "Waiting for friends" });
      await who.waitFor();
      assert.ok((await box(who)).height >= 44, "map card who row is 44px+");
      await page.screenshot({ path: shot(`map-card-w${width}.png`) });
      await who.tap();
      await page.getByRole("dialog", { name: "People joining" }).waitFor();
    } finally {
      await page.context().close();
    }
  }
});
