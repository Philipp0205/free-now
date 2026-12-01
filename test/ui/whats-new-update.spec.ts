import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { UA, testEmail, useHangry } from "./harness.js";
import { readBuilt } from "../built.js";

// Fake people and plans only. Screenshots go to test/ui/screenshots (gitignored).
const SHOT_DIR = path.resolve("test/ui/screenshots/whats-new-update");

const hangry = useHangry({ tz: "UTC" });

type Entry = { id: string };
const ENTRIES = JSON.parse(fs.readFileSync(path.resolve("public/whats-new.json"), "utf8")) as Entry[];
const NEWEST = ENTRIES[0].id;
const SECOND = ENTRIES[1].id;

/**
 * A front for the real test server that serves the built /js/app.js, /sw.js and /whats-new.json per build:
 * build A has the shipped entries without the newest one, build B has all of them. Everything else passes through.
 */
async function startBuilds() {
  const upstream = new URL(hangry.baseUrl);
  const appJs = readBuilt("js/app.js");
  const swJs = readBuilt("sw.js");
  let current = "A";
  const server = http.createServer((req, res) => {
    const pathname = new URL(req.url ?? "/", "http://x").pathname;
    const headers = { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-cache" };
    if (req.method === "GET" && pathname === "/js/app.js") {
      res.writeHead(200, headers);
      res.end(`${appJs}\nwindow.__HANGRY_BUILD__=${JSON.stringify(current)};\n`);
      return;
    }
    if (req.method === "GET" && pathname === "/sw.js") {
      res.writeHead(200, headers);
      res.end(`${swJs}\n// test build ${current}\n`);
      return;
    }
    if (req.method === "GET" && pathname === "/whats-new.json") {
      res.writeHead(200, { "content-type": "application/json", "cache-control": "no-cache" });
      res.end(JSON.stringify(current === "A" ? ENTRIES.slice(1) : ENTRIES));
      return;
    }
    const forward = http.request(
      { host: upstream.hostname, port: upstream.port, method: req.method, path: req.url, headers: { ...req.headers, host: upstream.host } },
      (response) => {
        res.writeHead(response.statusCode ?? 502, response.headers);
        response.pipe(res);
      },
    );
    forward.on("error", () => {
      if (!res.headersSent) res.writeHead(502);
      res.end();
    });
    req.pipe(forward);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  return {
    baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    serve(label: string) { current = label; },
    close: async () => {
      server.closeAllConnections?.();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

/** A host with a circle and a plan, whose seen What's new id (on the server) is `seen`. */
async function seed(seen: string) {
  const host = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Hana" });
  const circle = (await hangry.call("POST", "/api/circles", host.token, { name: "Update crew" })).circle;
  await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Finn", code: circle.inviteCode });
  const day = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  await hangry.call("POST", "/api/plans", host.token, { note: "Sushi night", date: day, time: "19:30" });
  await hangry.call("POST", "/api/me/whats-new", host.token, { id: seen });
  return host;
}

/**
 * A phone context. The 3s poll is off (test only), Date.now can be pushed with window.__skew, and
 * window.__swChanges counts controllerchange events. The local seen id is only seeded when not set yet.
 */
async function newContext(token: string, seen: string) {
  const context = await hangry.browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, userAgent: UA, colorScheme: "dark" });
  await context.addInitScript(({ value, seenId }) => {
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_installed", "1");
    localStorage.setItem("fn_install_later", String(Date.now()));
    if (!localStorage.getItem("fn_whats_new_seen")) localStorage.setItem("fn_whats_new_seen", seenId);
    const original = window.setInterval.bind(window);
    window.setInterval = ((handler: TimerHandler, ms?: number, ...args: unknown[]) => (
      ms === 3000 ? 0 : original(handler, ms, ...args)
    )) as typeof window.setInterval;
    const realNow = Date.now.bind(Date);
    Date.now = () => realNow() + ((window as unknown as { __skew?: number }).__skew || 0);
    const win = window as unknown as { __swChanges: number };
    win.__swChanges = 0;
    navigator.serviceWorker.addEventListener("controllerchange", () => { win.__swChanges += 1; });
  }, { value: token, seenId: seen });
  await context.route("https://*.tile.openstreetmap.org/**", (route) => route.fulfill({ status: 204, body: "" }));
  return context;
}

/** A page in the context that counts its loads and collects page errors. */
function trackedPage(page: Page) {
  const log = { loads: 0, errors: [] as string[] };
  page.on("load", () => { log.loads += 1; });
  page.on("pageerror", (error) => log.errors.push(error.message));
  return log;
}

/** Opens the app and waits until the worker controls the page. */
async function openApp(page: Page, baseUrl: string) {
  await page.goto(baseUrl);
  await page.locator("nav.tabbar").waitFor();
  await page.locator(".card-plan").first().waitFor();
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  await page.waitForLoadState("networkidle");
  // Let the browser's own update check for build A finish, or a pull right after a deploy can be folded into it.
  await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration())?.update(); });
  await page.waitForTimeout(300);
}

const runningBuild = (page: Page) => page.evaluate(() => (window as unknown as { __HANGRY_BUILD__?: string }).__HANGRY_BUILD__ ?? "");
const waitForBuild = (page: Page, label: string) => page.waitForFunction((want) => (window as unknown as { __HANGRY_BUILD__?: string }).__HANGRY_BUILD__ === want, label, { timeout: 30_000 });
/**
 * Waits for the new worker to take over. On a loaded box Chrome sometimes leaves the installed worker waiting even
 * though sw.js calls skipWaiting(), so after a few seconds ask the browser to skip the wait itself (what skipWaiting does).
 */
async function waitForTakeover(page: Page) {
  const taken = () => page.evaluate(() => (window as unknown as { __swChanges: number }).__swChanges > 0);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("ServiceWorker.enable");
  for (let waited = 0; waited < 30_000 && !(await taken()); waited += 1000) {
    if (waited >= 5000) await cdp.send("ServiceWorker.skipWaiting", { scopeURL: `${new URL(page.url()).origin}/` }).catch(() => {});
    await page.waitForTimeout(1000);
  }
  await cdp.detach().catch(() => {});
  assert.ok(await taken(), "the new worker took over");
}
const resetTakeover = (page: Page) => page.evaluate(() => { (window as unknown as { __swChanges: number }).__swChanges = 0; });
const whatsNewDialog = (page: Page) => page.getByRole("dialog", { name: "What's new", exact: true });
const localSeen = (page: Page) => page.evaluate(() => localStorage.getItem("fn_whats_new_seen"));
const serverSeen = async (token: string) => (await hangry.call("GET", "/api/me", token)).user.whatsNewSeen;
const comeBack = (page: Page) => page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
const skewClock = (page: Page, ms: number) => page.evaluate((value) => { (window as unknown as { __skew: number }).__skew = value; }, ms);

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

/** A one finger drag straight down, with real touch events. Resolves with a function that lifts the finger. */
async function pullDown(page: Page, { distance = 160, fromY = 140 } = {}) {
  const cdp = await page.context().newCDPSession(page);
  const x = Math.round(page.viewportSize()!.width / 2);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y: fromY }] });
  for (let step = 1; step <= 8; step += 1) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: fromY + Math.round((distance * step) / 8) }] });
  }
  return async () => {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await cdp.detach();
  };
}

/** Waits (up to 10s) until the page has loaded `want` times in total. */
async function expectLoads(log: { loads: number }, want: number) {
  for (let waited = 0; log.loads < want && waited < 10_000; waited += 100) await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(log.loads, want, "exactly one reload, into build B");
}

/** Got it on the open dialog: one reload into build B, and no dialog after it. */
async function gotItThenReloadIntoB(page: Page, log: { loads: number }, token: string) {
  await whatsNewDialog(page).getByRole("button", { name: "Got it", exact: true }).tap();
  await waitForBuild(page, "B");
  await page.waitForFunction(() => document.readyState === "complete");
  await expectLoads(log, 2);
  await page.locator("nav.tabbar").waitFor();
  await page.waitForTimeout(2500);
  assert.equal(await whatsNewDialog(page).count(), 0, "no What's new dialog after the reload");
  assert.equal(log.loads, 2, "no reload loop");
  assert.equal(await localSeen(page), NEWEST);
  assert.equal(await serverSeen(token), NEWEST);
}

test("cold start after a deploy: What's new opens and stays open through the worker takeover, then Got it reloads once", { timeout: 120_000 }, async () => {
  assert.ok(ENTRIES.length >= 3);
  const builds = await startBuilds();
  const host = await seed(SECOND);
  const context = await newContext(host.token, SECOND);
  try {
    const first = await context.newPage();
    await openApp(first, builds.baseUrl);
    assert.equal(await runningBuild(first), "A");
    assert.equal(await whatsNewDialog(first).count(), 0, "nothing new on build A");
    await first.close();

    builds.serve("B");
    const page = await context.newPage();
    const log = trackedPage(page);
    await page.goto(builds.baseUrl);
    await whatsNewDialog(page).waitFor({ timeout: 15_000 });
    assert.equal(await runningBuild(page), "B");
    await waitForTakeover(page);
    await page.waitForTimeout(6000);
    await whatsNewDialog(page).waitFor();
    assert.equal(log.loads, 1, "no reload while the dialog is open");
    await shot(page, "cold-start-open");

    await gotItThenReloadIntoB(page, log, host.token);
    await shot(page, "cold-start-after");
    assert.deepEqual(log.errors, []);
  } finally {
    await context.close();
    await builds.close();
  }
});

test("pull to refresh after a deploy: What's new opens and stays open, then Got it reloads once", { timeout: 120_000 }, async () => {
  const builds = await startBuilds();
  const host = await seed(SECOND);
  const context = await newContext(host.token, SECOND);
  try {
    const page = await context.newPage();
    const log = trackedPage(page);
    await openApp(page, builds.baseUrl);
    assert.equal(await runningBuild(page), "A");
    assert.equal(await whatsNewDialog(page).count(), 0);

    builds.serve("B");
    await resetTakeover(page);
    const lift = await pullDown(page);
    await page.locator(".ak-ptr").waitFor();
    await lift();
    await whatsNewDialog(page).waitFor({ timeout: 15_000 });
    await waitForTakeover(page);
    await page.waitForTimeout(6000);
    await whatsNewDialog(page).waitFor();
    assert.equal(log.loads, 1, "no reload while the dialog is open");
    assert.equal(await runningBuild(page), "A");
    await shot(page, "pull-open");

    await gotItThenReloadIntoB(page, log, host.token);
    assert.deepEqual(log.errors, []);
  } finally {
    await context.close();
    await builds.close();
  }
});

test("an open chat or a focused field still holds the reload, and it applies once they are gone", { timeout: 150_000 }, async () => {
  const builds = await startBuilds();
  const host = await seed(NEWEST);
  const context = await newContext(host.token, NEWEST);
  try {
    const page = await context.newPage();
    const log = trackedPage(page);
    await openApp(page, builds.baseUrl);

    // 1. A focused sheet field holds it until the field loses focus.
    await page.getByRole("button", { name: "Let friends know you're free now" }).tap();
    await page.locator(".sheet").waitFor();
    const note = page.locator("#sheet-note");
    await note.tap();
    builds.serve("B");
    await skewClock(page, 61_000);
    await comeBack(page);
    await page.waitForTimeout(3500);
    assert.equal(log.loads, 1, "no reload while a field is focused");
    assert.equal(await runningBuild(page), "A");
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await waitForBuild(page, "B");
    assert.equal(log.loads, 2, "applied after the field lost focus");
    await page.locator("nav.tabbar").waitFor();
    assert.equal(await whatsNewDialog(page).count(), 0, "nothing new to show");

    // 2. An open chat holds it until the chat is closed.
    await page.waitForLoadState("networkidle");
    await page.locator("nav.tabbar").getByRole("button", { name: "Chat", exact: true }).tap();
    await page.locator(".chat-screen").waitFor();
    builds.serve("C");
    await skewClock(page, 122_000);
    await comeBack(page);
    await page.waitForTimeout(3500);
    assert.equal(log.loads, 2, "no reload while a chat is open");
    assert.equal(await runningBuild(page), "B");
    await shot(page, "chat-held");
    await page.locator(".chat-screen").getByRole("button", { name: "Back", exact: true }).tap();
    await waitForBuild(page, "C");
    assert.equal(log.loads, 3, "applied after the chat closed");
    assert.deepEqual(log.errors, []);
  } finally {
    await context.close();
    await builds.close();
  }
});
