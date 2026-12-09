import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { skipWhatsNew } from "./whats-new-seen.js";
import { UA, openEventsMap, useHangry } from "./harness.js";
import { testEmail } from "../http.js";

const TZ = "Europe/Berlin";
/** Screenshots of the Share item in the card menu. Gitignored. */
const SHOT_DIR = path.resolve("test/ui/screenshots/card-share-menu");

/** navigator.share and clipboard stubs. __shareMode: "ok" | "none"; __clipMode: "ok" | "fail". */
const STUBS = `(() => {
  window.__shareMode = "ok";
  window.__clipMode = "ok";
  window.__shares = [];
  window.__copied = [];
  const share = (data) => { window.__shares.push(JSON.parse(JSON.stringify(data))); return Promise.resolve(); };
  Object.defineProperty(Navigator.prototype, "share", {
    configurable: true,
    get() { return window.__shareMode === "none" ? undefined : share; },
  });
  Object.defineProperty(Navigator.prototype, "canShare", { configurable: true, get() { return undefined; } });
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: {
      writeText: async (text) => {
        if (window.__clipMode === "fail") throw new DOMException("Denied", "NotAllowedError");
        window.__copied.push(text);
      },
    },
  });
  const exec = document.execCommand.bind(document);
  document.execCommand = (name, ...rest) => (window.__clipMode === "fail" && name === "copy" ? false : exec(name, ...rest));
})();`;

const hangry = useHangry({ tz: TZ });
const { call } = hangry;

type Person = { token: string; user: { id: string; name: string } };

async function people() {
  const host: Person = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Hana" });
  const { circle } = await call("POST", "/api/circles", host.token, { name: "Kreuzberg crew" });
  const friend: Person = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Finn", code: circle.inviteCode });
  return { host, friend };
}

const makePlan = async (token: string, body: Record<string, unknown>) => (await call("POST", "/api/plans", token, { time: "18:30", ...body })).plan;

async function phone(token: string): Promise<Page> {
  const context = await hangry.browser.newContext({ viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true, userAgent: UA, timezoneId: TZ });
  await skipWhatsNew(context);
  await context.addInitScript(STUBS);
  await context.addInitScript((value) => {
    localStorage.setItem("fn_install_later", String(Date.now()));
    localStorage.setItem("fn_token", value);
  }, token);
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => route.fulfill({ status: 204, body: "" }));
  const page = await context.newPage();
  await page.goto(hangry.baseUrl);
  return page;
}

const planCard = (page: Page, note: string) => page.locator(".card-plan", { has: page.getByRole("heading", { name: note }) });
const win = <T>(page: Page, key: string) => page.evaluate((name) => (window as any)[name], key) as Promise<T>;
const menuTexts = (page: Page) => page.getByRole("menu").getByRole("menuitem").allInnerTexts();

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

test("the Now card has no Share button; its menu has Share, and one tap shares the link and closes the menu", { timeout: 90_000 }, async () => {
  const { host, friend } = await people();
  const plan = await makePlan(host.token, { note: "Bouldering" });
  const page = await phone(friend.token);
  try {
    const card = planCard(page, "Bouldering");
    await card.waitFor();
    assert.equal(await card.locator(".card-share").count(), 0, "no Share button on the Now card");
    await card.locator(".card-more").click();
    const share = page.getByRole("menuitem", { name: "Share", exact: true });
    assert.equal((await menuTexts(page))[0], "Share");
    await shot(page, "1-menu");
    await share.click();
    await page.waitForFunction(() => (window as any).__shares.length === 1);
    const [payload] = await win<any[]>(page, "__shares");
    assert.equal(payload.url, `${hangry.baseUrl}/p/${plan.shareId}`);
    assert.equal(payload.title, "Bouldering");
    await page.getByRole("menu").waitFor({ state: "detached" });
  } finally {
    await page.context().close();
  }
});

test("no link yet: the first tap keeps the menu open on Send link, the second shares and closes", { timeout: 90_000 }, async () => {
  const { host, friend } = await people();
  const plan = await makePlan(host.token, { note: "Lake swim" });
  await call("DELETE", `/api/plans/${plan.id}/share`, host.token);
  const page = await phone(friend.token);
  try {
    await planCard(page, "Lake swim").locator(".card-more").click();
    await page.getByRole("menuitem", { name: "Share", exact: true }).click();
    const send = page.getByRole("menuitem", { name: "Send link", exact: true });
    await send.waitFor();
    assert.equal(await page.getByRole("menu").count(), 1, "menu still open");
    assert.deepEqual(await win(page, "__shares"), [], "the request alone opened no share sheet");
    await shot(page, "2-send-link");
    await send.click();
    await page.waitForFunction(() => (window as any).__shares.length === 1);
    assert.match((await win<any[]>(page, "__shares"))[0].url, /\/p\/[A-Za-z0-9_-]{24}$/);
    await page.getByRole("menu").waitFor({ state: "detached" });
  } finally {
    await page.context().close();
  }
});

test("no link and no share sheet: a failed copy leaves Copy link in the open menu, the retry copies and closes", { timeout: 90_000 }, async () => {
  const { host, friend } = await people();
  const plan = await makePlan(host.token, { note: "Board games" });
  await call("DELETE", `/api/plans/${plan.id}/share`, host.token);
  const page = await phone(friend.token);
  try {
    await page.evaluate(() => {
      (window as any).__shareMode = "none";
      (window as any).__clipMode = "fail";
    });
    await planCard(page, "Board games").locator(".card-more").click();
    await page.getByRole("menuitem", { name: "Share", exact: true }).click();
    const copy = page.getByRole("menuitem", { name: "Copy link", exact: true });
    await copy.waitFor();
    await shot(page, "3-copy-link");
    await page.evaluate(() => { (window as any).__clipMode = "ok"; });
    await copy.click();
    await page.waitForFunction(() => (window as any).__copied.length === 1);
    await page.getByRole("menu").waitFor({ state: "detached" });
  } finally {
    await page.context().close();
  }
});

test("free posts and ended plans have no Share in the menu", { timeout: 90_000 }, async () => {
  const { host, friend } = await people();
  await makePlan(host.token, { note: "Open plan" });
  const stale = await makePlan(host.token, { note: "Yesterday plan" });
  await call("POST", "/api/socials", host.token, { note: "Free for coffee" });
  const page = await phone(friend.token);
  try {
    await page.route("**/api/plans", async (route) => {
      if (route.request().method() !== "GET") return route.fallback();
      const response = await route.fetch();
      const body = await response.json();
      for (const row of body.plans) if (row.id === stale.id) row.forDate = "2020-01-01";
      return route.fulfill({ response, json: body });
    });
    await page.reload();
    await planCard(page, "Open plan").waitFor();
    await page.locator(".card-now", { hasText: "Free for coffee" }).locator(".card-more").click();
    assert.equal((await menuTexts(page)).includes("Share"), false, "free post");
    await page.keyboard.press("Escape");
    await page.getByRole("menu").waitFor({ state: "detached" });
    await planCard(page, "Yesterday plan").locator(".card-more").click();
    assert.equal((await menuTexts(page)).includes("Share"), false, "ended plan");
  } finally {
    await page.context().close();
  }
});

test("the map card keeps its Share button and its menu has no Share item", { timeout: 90_000 }, async () => {
  const { host, friend } = await people();
  await makePlan(host.token, { note: "Map crag", place: "Hall", lat: 52.5, lng: 13.42, precise: true });
  const page = await phone(friend.token);
  try {
    await openEventsMap(page);
    const pin = page.locator(".leaflet-marker-icon.pin").first();
    await pin.waitFor({ timeout: 10_000 });
    await page.waitForTimeout(400);
    await pin.click();
    const card = page.locator(".map-card");
    await card.waitFor();
    await card.getByRole("button", { name: "Share Map crag", exact: true }).waitFor();
    await card.locator(".card-more").click();
    const texts = await menuTexts(page);
    assert.equal(texts.includes("Share"), false, JSON.stringify(texts));
    await shot(page, "4-map-card");
  } finally {
    await page.context().close();
  }
});
