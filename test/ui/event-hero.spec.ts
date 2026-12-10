import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { skipWhatsNew } from "./whats-new-seen.js";
import { UA, dismissPaymentReminder, useHangry } from "./harness.js";
import { testEmail } from "../http.js";

// Fake people and a generated picture only. Screenshots go to test/ui/screenshots/event-hero (gitignored).
const SHOT_DIR = path.resolve("test/ui/screenshots/event-hero");
// Tue 10 Nov 2026, 11:00 UTC. Server and browser share this clock.
const NOW = Date.parse("2026-11-10T11:00:00Z");
const DAY = "2026-11-10";
const hangry = useHangry({ tz: "UTC", now: () => NOW });

function png(): Buffer {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  const chunk = (type: string, data: Buffer): Buffer => {
    const body = Buffer.concat([Buffer.from(type), data]);
    let crc = 0xffffffff;
    for (const byte of body) crc = table[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
    const head = Buffer.alloc(4);
    head.writeUInt32BE(data.length);
    const tail = Buffer.alloc(4);
    tail.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
    return Buffer.concat([head, body, tail]);
  };
  const w = 320;
  const h = 180;
  const rows = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const at = y * (w * 3 + 1) + 1 + x * 3;
      rows[at] = Math.round(255 - (x / w) * 200);
      rows[at + 1] = Math.round(120 + (y / h) * 100);
      rows[at + 2] = Math.round(60 + (x / w) * 180);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}
const PNG = png();

/** Counts hero morphs (sheet-hero.js) as the stage layer is switched on. A string, so tsx adds no helper to the page. */
const SPY = `(() => {
  const log = { calls: 0, pointerEvents: [] };
  window.__hero = log;
  new MutationObserver((records) => {
    for (const record of records) {
      const node = record.target;
      // A switch to "on" always comes from "off" or no value; the records are read later, so use the old value.
      if (record.type === "attributes" && node.classList?.contains("event-hero-layer") && record.oldValue !== "on") {
        log.calls += 1;
        log.pointerEvents.push(getComputedStyle(node).pointerEvents + "/" + node.getAttribute("aria-hidden"));
      }
    }
  }).observe(document, { attributes: true, attributeFilter: ["data-hero"], attributeOldValue: true, subtree: true });
})();`;

type Log = { calls: number; pointerEvents: string[] };

const hero = (page: Page): Promise<Log> => page.evaluate("window.__hero") as Promise<Log>;
const resetHero = (page: Page) => page.evaluate("Object.assign(window.__hero, { calls: 0, pointerEvents: [] })");

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`), animations: "disabled" });
}

/** Waits for the html class to go, then asserts no hero name is left anywhere (inline or computed). */
async function assertClean(page: Page) {
  await page.waitForFunction(() => !document.documentElement.className.includes("event-hero"));
  assert.equal(await page.locator(".event-hero-layer[data-hero=on]").count(), 0, "the stage is switched off");
  const hidden = await page.evaluate(`[...document.querySelectorAll(".sheet-full, article.card, button.compact-row")].filter((n) => n.style.opacity === "0").length`);
  assert.equal(hidden, 0, "nothing stays hidden after the hero");
}


/** Alex hosts "Lantern night" (with a photo) and six fillers, all today, so the list scrolls. */
async function seed() {
  const alex = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Alex" });
  const circle = (await hangry.call("POST", "/api/circles", alex.token, { name: "Friends" })).circle;
  hangry.confirmEmails();
  const lantern = (await hangry.call("POST", `/api/plans?circle=${circle.id}`, alex.token, { note: "Lantern night", place: "Pier", date: DAY, time: "12:00" })).plan;
  const up = await fetch(`${hangry.baseUrl}/api/plans/${lantern.id}/photo`, { method: "PUT", headers: { authorization: `Bearer ${alex.token}`, "content-type": "image/png" }, body: PNG });
  assert.equal(up.status, 200);
  const fillers: string[] = [];
  for (let n = 1; n <= 6; n++) {
    fillers.push((await hangry.call("POST", `/api/plans?circle=${circle.id}`, alex.token, { note: `Filler ${n}`, date: DAY, time: `${12 + n}:00` })).plan.id);
  }
  return { alex, circle, lantern: lantern.id as string, fillers };
}

async function phone(token: string, circleId: string, opts: { reduced?: boolean; compact?: boolean } = {}): Promise<Page> {
  const context = await hangry.browser.newContext({
    viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true, userAgent: UA, colorScheme: "dark",
    reducedMotion: opts.reduced ? "reduce" : "no-preference",
  });
  await skipWhatsNew(context);
  await context.addInitScript(([value, circle, compact]) => {
    localStorage.setItem("fn_install_later", String(Date.now()));
    localStorage.setItem("fn_installed", "1");
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_circle", circle);
    if (compact) localStorage.setItem("fn_compact_home", "1");
  }, [token, circleId, opts.compact ? "1" : ""]);
  await context.addInitScript(SPY);
  await context.route(/arcgisonline|tile\.openstreetmap|basemaps\.cartocdn|protomaps|\.pmtiles/, (route) => route.fulfill({ status: 204, body: "" }));
  const page = await context.newPage();
  await page.clock.setFixedTime(NOW);
  await page.goto(hangry.baseUrl);
  await page.getByRole("heading", { name: "Now", exact: true, level: 1 }).waitFor();
  await dismissPaymentReminder(page);
  // The hero stage is built at idle; before it exists a tap opens without a hero.
  await page.locator(".event-hero-layer").waitFor({ state: "attached" });
  return page;
}

const details = (page: Page) => page.locator(".sheet-full");
const cardOf = (page: Page, id: string) => page.locator(`article[data-plan="${id}"]`);

async function photoLoaded(page: Page, selector: string) {
  await page.waitForFunction((sel) => {
    const img = document.querySelector<HTMLImageElement>(`${sel} img`);
    return !!img && img.complete && img.naturalWidth > 0;
  }, selector);
}

test("opening a card with a photo runs one hero, and nothing is left over after", { timeout: 180_000 }, async () => {
  const { alex, circle, lantern } = await seed();
  const page = await phone(alex.token, circle.id);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  try {
    const card = cardOf(page, lantern);
    await card.locator(".event-photo").waitFor();
    await photoLoaded(page, `article[data-plan="${lantern}"] .event-photo`);
    await shot(page, "home-before-open");
    const entries = await page.evaluate("history.length") as number;
    await card.locator(".card-body").click();
    await details(page).waitFor();
    const log = await hero(page);
    assert.equal(log.calls, 1, "one transition");
    assert.deepEqual(log.pointerEvents, ["none/true"], "the layer takes no taps and is hidden from assistive tech");
    assert.equal(await details(page).locator("h2").textContent(), "Lantern night");
    assert.equal(await page.evaluate("history.length"), entries + 1, "one history entry");
    await assertClean(page);
    await shot(page, "details-after-open");
    assert.deepEqual(errors, []);
  } finally {
    await page.context().close();
  }
});

test("closing with the x, the scrim and Back each run one hero back into the card", { timeout: 180_000 }, async () => {
  const { alex, circle, lantern } = await seed();
  const page = await phone(alex.token, circle.id);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  try {
    const card = cardOf(page, lantern);
    const closers: Array<[string, () => Promise<unknown>]> = [
      ["x", () => details(page).locator(".sheet-close").click()],
      ["scrim", () => page.locator(".scrim").dispatchEvent("click")],
      ["back", () => page.goBack()],
    ];
    for (const [label, close] of closers) {
      await card.locator(".card-body").click();
      await details(page).waitFor();
      await assertClean(page);
      await resetHero(page);
      await close();
      await details(page).waitFor({ state: "detached" });
      await card.waitFor();
      const log = await hero(page);
      assert.equal(log.calls, 1, `${label}: one transition`);

      assert.equal(await page.locator(".sheet-leaving, body > div > .sheet").count(), 0, `${label}: no slide-out copy`);
      await assertClean(page);
      assert.equal(await page.evaluate("history.state && history.state.hangryOverlay || 0"), 0, `${label}: the overlay entry is gone`);
    }
    await shot(page, "home-after-close");
    assert.deepEqual(errors, []);
  } finally {
    await page.context().close();
  }
});

test("a card scrolled down the list opens and closes with a hero, and a compact row too", { timeout: 180_000 }, async () => {
  const { alex, circle, fillers } = await seed();
  const page = await phone(alex.token, circle.id);
  try {
    const last = cardOf(page, fillers[5]!);
    await last.scrollIntoViewIfNeeded();
    const scrolled = await page.evaluate("document.scrollingElement.scrollTop") as number;
    assert.ok(scrolled > 200, `the list is scrolled (${scrolled})`);
    await resetHero(page);
    await last.locator(".card-body").click();
    await details(page).waitFor();
    await details(page).locator(".sheet-close").click();
    await details(page).waitFor({ state: "detached" });
    assert.equal((await hero(page)).calls, 2, "open and close both ran a hero");
    await assertClean(page);
  } finally {
    await page.context().close();
  }
  const compact = await phone(alex.token, circle.id, { compact: true });
  try {
    const row = compact.locator(`button.compact-row[data-plan="${fillers[0]}"]`);
    await row.waitFor();
    await resetHero(compact);
    await row.click();
    await details(compact).waitFor();
    const log = await hero(compact);
    assert.equal(log.calls, 1);
    await details(compact).locator(".sheet-close").click();
    await details(compact).waitFor({ state: "detached" });
    assert.equal((await hero(compact)).calls, 2);
    await assertClean(compact);
  } finally {
    await compact.context().close();
  }
});

test("a sheet opened from the calendar, or whose card is gone, closes without a hero", { timeout: 180_000 }, async () => {
  const { alex, circle, lantern } = await seed();
  const page = await phone(alex.token, circle.id);
  try {
    await page.locator(".tabbar").getByRole("button", { name: "Events", exact: true }).click();
    await page.locator(".cal-grid").waitFor({ timeout: 10_000 });
    await page.locator(`.cal-cell[data-day="${DAY}"]`).click();
    await page.locator(".cal-day .cal-event", { hasText: "Lantern night" }).click();
    await details(page).waitFor();
    await details(page).locator(".sheet-close").click();
    await details(page).waitFor({ state: "detached" });
    assert.equal((await hero(page)).calls, 0, "no transition from the calendar");
  } finally {
    await page.context().close();
  }
  const away = await phone(alex.token, circle.id);
  try {
    await cardOf(away, lantern).locator(".card-body").click();
    await details(away).waitFor();
    await away.evaluate(`document.querySelector('article[data-plan="${lantern}"]').remove()`);
    await resetHero(away);
    await details(away).locator(".sheet-close").click();
    await details(away).waitFor({ state: "detached" });
    assert.equal((await hero(away)).calls, 0, "no transition without a card on screen");
    await assertClean(away);
  } finally {
    await away.context().close();
  }
});

test("a double tap on a card opens one sheet and one history entry", { timeout: 180_000 }, async () => {
  const { alex, circle, lantern } = await seed();
  const page = await phone(alex.token, circle.id);
  try {
    const entries = await page.evaluate("history.length") as number;
    await cardOf(page, lantern).locator(".card-body").click({ clickCount: 2, delay: 0 });
    await details(page).waitFor();
    await assertClean(page);
    assert.equal(await details(page).count(), 1);
    assert.equal((await hero(page)).calls, 1, "one transition");
    assert.equal(await page.evaluate("history.length"), entries + 1, "one history entry");
    assert.equal(await page.evaluate("history.state.hangryOverlay"), 1);
  } finally {
    await page.context().close();
  }
});

test("under reduced motion there is no transition at all, and the sheet still opens and closes", { timeout: 180_000 }, async () => {
  const { alex, circle, lantern } = await seed();
  const page = await phone(alex.token, circle.id, { reduced: true });
  try {
    await cardOf(page, lantern).locator(".card-body").click();
    await details(page).waitFor();
    await details(page).locator(".sheet-close").click();
    await details(page).waitFor({ state: "detached" });
    assert.equal((await hero(page)).calls, 0, "no hero layer was added");
    await assertClean(page);
  } finally {
    await page.context().close();
  }
});

test("the x is centred in its button", { timeout: 180_000 }, async () => {
  const { alex, circle, lantern } = await seed();
  const page = await phone(alex.token, circle.id);
  try {
    await cardOf(page, lantern).locator(".card-body").click();
    await details(page).waitFor();
    await assertClean(page);
    const off = await page.evaluate(`(() => {
      const button = document.querySelector(".sheet-close").getBoundingClientRect();
      const x = document.querySelector(".sheet-close svg path").getBoundingClientRect();
      return { dx: x.left + x.width / 2 - (button.left + button.width / 2), dy: x.top + x.height / 2 - (button.top + button.height / 2) };
    })()`) as { dx: number; dy: number };
    assert.ok(Math.abs(off.dx) <= 0.5, `horizontal offset ${off.dx}`);
    assert.ok(Math.abs(off.dy) <= 0.5, `vertical offset ${off.dy}`);
    await shot(page, "close-x-centred");
  } finally {
    await page.context().close();
  }
});

/** In the page: pauses the stage animations the moment a morph starts, then steps time and reads both titles. */
const STEP = `(async () => {
  const layer = document.querySelector(".event-hero-layer");
  const doc = layer.querySelector("iframe").contentDocument;
  const seen = (node) => { let o = 1; for (let n = node; n && n.nodeType === 1; n = n.parentElement) o *= Number(getComputedStyle(n).opacity); return o; };
  const title = (root) => [...root.querySelectorAll("*")].find((n) => !n.children.length && n.textContent.trim() === "Lantern night");
  const animations = doc.getAnimations();
  animations.forEach((a) => a.pause());
  const out = [];
  for (let t = 0; t <= 300; t += 30) {
    animations.forEach((a) => { a.currentTime = t; });
    const card = title(doc.querySelector("article.card, button.compact-row"));
    const sheet = title(doc.querySelector(".sheet-full"));
    out.push({ t, card: seen(card), sheet: seen(sheet) });
  }
  return out;
})()`;

test("mid-morph the card text and the sheet title never show together", { timeout: 180_000 }, async () => {
  const { alex, circle, lantern } = await seed();
  const page = await phone(alex.token, circle.id);
  try {
    // Pause in the same task the morph starts in, before the first frame, so the steps are exact.
    await page.evaluate(`new MutationObserver(() => {
      const layer = document.querySelector(".event-hero-layer");
      if (layer.dataset.hero !== "on") return;
      window.__steps = ${STEP};
    }).observe(document.querySelector(".event-hero-layer"), { attributes: true, attributeFilter: ["data-hero"] })`);
    await cardOf(page, lantern).locator(".card-body").click();
    const steps = await page.waitForFunction("window.__steps").then((handle) => handle.jsonValue()) as Array<{ t: number; card: number; sheet: number }>;
    assert.equal(steps.length, 11);
    for (const step of steps) assert.ok(step.card * step.sheet <= 0.1, `t=${step.t}: card ${step.card}, sheet ${step.sheet}`);
    assert.equal(steps[0]!.card, 1, "the card text shows at the start");
    assert.equal(steps[10]!.sheet, 1, "the sheet shows at the end");
  } finally {
    await page.context().close();
  }
});

test("one stage iframe is reused for every morph", { timeout: 180_000 }, async () => {
  const { alex, circle, lantern } = await seed();
  const page = await phone(alex.token, circle.id);
  try {
    for (let n = 0; n < 3; n++) {
      await cardOf(page, lantern).locator(".card-body").click();
      await details(page).waitFor();
      await assertClean(page);
      await details(page).locator(".sheet-close").click();
      await details(page).waitFor({ state: "detached" });
      await assertClean(page);
    }
    assert.equal(await page.locator("iframe").count(), 1, "at most one iframe");
    assert.equal((await hero(page)).calls, 6, "all six morphs ran in it");
  } finally {
    await page.context().close();
  }
});
