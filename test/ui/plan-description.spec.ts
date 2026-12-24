import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { openPlanSheet, submitPlan } from "./plan-sheet.js";
import { FIELD_REVEAL_MS, UA as CHROME_UA, openEventsMap, testEmail, useHangry } from "./harness.js";

const LONG = "Meet at the side door, not the front. Bring a jacket because we sit outside until late. "
  + "Menu is at https://example.com/menu and we split the bill. Text me if you run late, I will save you a seat.";

const hangry = useHangry();
const SHOT_DIR = path.resolve("test/ui/screenshots/plan-description");

const vvMock = `(() => {
  const bucket = { height: null, offsetTop: 0 };
  const listeners = new Map();
  const fake = {
    get width() { return window.innerWidth; },
    get height() { return bucket.height == null ? window.innerHeight : bucket.height; },
    get offsetTop() { return bucket.offsetTop; },
    get offsetLeft() { return 0; },
    get pageTop() { return bucket.offsetTop; },
    get pageLeft() { return 0; },
    get scale() { return 1; },
    addEventListener(type, fn) {
      let set = listeners.get(type);
      if (!set) { set = new Set(); listeners.set(type, set); }
      set.add(fn);
    },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
    dispatchEvent(event) {
      for (const fn of listeners.get(event.type) ?? []) fn(event);
      return true;
    },
  };
  window.__setVisualViewport = (next) => {
    if ("height" in next) bucket.height = next.height;
    if ("offsetTop" in next) bucket.offsetTop = next.offsetTop;
    fake.dispatchEvent(new Event("resize"));
    fake.dispatchEvent(new Event("scroll"));
  };
  Object.defineProperty(window, "visualViewport", { configurable: true, get: () => fake });
})();`;

test("host adds a description in Edit, the card expands it in place and the map expands it", { timeout: 120_000 }, async () => {
  const page = await phone(412, 915, false);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  try {
    await signIn(page, "Alex");
    await addPlan(page, "Dinner on the roof");
    // The create sheet has the same field, empty to start with.
    await openPlanSheet(page);
    await page.locator("#sheet-note").waitFor();
    assert.equal(await page.locator("#sheet-description").count(), 1, "the description is always on the sheet");
    assert.equal(await page.locator(".sheet textarea").count(), 2, "the text field and the description");
    assert.equal(await page.locator("#sheet-description").inputValue(), "");
    // The palette makes this sheet tall enough to cover the scrim's corner, so close it with the scrim's own click.
    await page.locator(".scrim").dispatchEvent("click");
    await page.locator("form.sheet").waitFor({ state: "detached" });

    await page.locator(".card-plan").getByRole("button", { name: /^More for / }).click();
    await page.getByRole("menuitem", { name: "Edit" }).click();
    const area = page.locator("#admin-description");
    await area.waitFor();
    assert.equal(await area.getAttribute("maxlength"), "280");
    await area.fill(LONG);
    const saved = page.waitForResponse((response) => response.request().method() === "PATCH" && response.url().includes("/api/plans/"));
    await page.locator(".sheet-dock").getByRole("button", { name: "Save" }).click();
    const response = await saved;
    assert.equal(response.status(), 200);
    assert.equal((await response.json()).plan.description, LONG);

    const desc = page.locator(".card-plan .plan-desc");
    await desc.waitFor();
    const lineHeight = await desc.evaluate((node) => parseFloat(getComputedStyle(node).lineHeight));
    const closed = await desc.boundingBox();
    assert.ok(closed && closed.height <= lineHeight * 2 + 2, `clamped height ${closed?.height} vs line ${lineHeight}`);
    assert.equal(await desc.locator("a").getAttribute("href"), "https://example.com/menu");

    await desc.click({ position: { x: 10, y: 5 } });
    assert.equal(await desc.getAttribute("aria-expanded"), "true");
    assert.ok(await desc.evaluate((node) => node.classList.contains("open")));
    assert.equal(await page.getByRole("dialog").count(), 0, "tapping the description opens no dialog");
    const openBox = await desc.boundingBox();
    assert.ok(openBox && closed && openBox.height > closed.height, "the description grew in place");
    // The open state is per plan, so the map would show it open too: put it away first.
    await desc.click({ position: { x: 10, y: 5 } });
    assert.equal(await desc.getAttribute("aria-expanded"), "false");

    await openEventsMap(page);
    const pin = page.locator(".leaflet-marker-icon.pin").first();
    await pin.waitFor({ timeout: 10_000 });
    await page.waitForTimeout(500);
    await pin.click();
    const mapDesc = page.locator(".map-card .plan-desc");
    await mapDesc.waitFor();
    assert.match((await mapDesc.textContent()) ?? "", /^Meet at the side door/);
    const mapClosed = await mapDesc.boundingBox();
    const mapLine = await mapDesc.evaluate((node) => parseFloat(getComputedStyle(node).lineHeight));
    assert.ok(mapClosed && mapClosed.height <= mapLine * 2 + 2, `map clamped ${mapClosed?.height}`);
    await mapDesc.click({ position: { x: 10, y: 5 } });
    assert.equal(await mapDesc.getAttribute("aria-expanded"), "true");
    assert.deepEqual(errors, []);
  } finally {
    await page.context().close();
  }
});

test("at 320 the Save button stays clear of the keyboard with the description focused", { timeout: 120_000 }, async () => {
  for (const mode of ["visual-viewport", "resizes-content"] as const) {
    const page = await phone(320, 568, mode === "visual-viewport");
    const label = mode;
    try {
      await signIn(page, "Alex");
      await addPlan(page, "Bagels");
      await page.locator(".card-plan").getByRole("button", { name: /^More for / }).click();
    await page.getByRole("menuitem", { name: "Edit" }).click();
      const area = page.locator("#admin-description");
      await area.waitFor();
      await area.focus();
      const kb = Math.round(568 * 0.42);
      if (mode === "visual-viewport") await page.evaluate((h) => (window as unknown as { __setVisualViewport: (next: object) => void }).__setVisualViewport({ height: h, offsetTop: 0 }), 568 - kb);
      else await page.setViewportSize({ width: 320, height: 568 - kb });
      await page.waitForTimeout(FIELD_REVEAL_MS + 300);
      await page.keyboard.type("Side door. ");
      await page.waitForTimeout(200);
      const report = await page.evaluate(() => {
        const problems: string[] = [];
        const vv = window.visualViewport!;
        const viewBottom = vv.offsetTop + vv.height;
        const area = document.getElementById("admin-description")!;
        const dock = document.querySelector(".sheet-dock")!;
        const head = document.querySelector(".sheet-head")!;
        const button = dock.querySelector("button[type=submit]")!;
        const b = button.getBoundingClientRect();
        const a = area.getBoundingClientRect();
        if (b.bottom > viewBottom + 1) problems.push(`Save ${b.top}-${b.bottom} below view ${viewBottom}`);
        const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
        if (hit !== button && !button.contains(hit)) problems.push(`Save covered by ${hit?.className}`);
        if (a.bottom > dock.getBoundingClientRect().top + 1) problems.push(`textarea ${a.bottom} under dock ${dock.getBoundingClientRect().top}`);
        if (a.top < head.getBoundingClientRect().bottom - 1) problems.push(`textarea ${a.top} under head`);
        if (document.activeElement !== area) problems.push("textarea lost focus");
        return problems;
      });
      assert.deepEqual(report, [], label);
      await page.locator(".sheet-dock button[type=submit]").click({ trial: true, timeout: 3000 });
      const saved = page.waitForResponse((response) => response.request().method() === "PATCH");
      await page.locator(".sheet-dock button[type=submit]").click();
      assert.equal((await (await saved).json()).plan.description, "Side door.", label);
    } finally {
      await page.context().close();
    }
  }
});

test("a plan added with a description shows it on the card (it expands there) and in the Edit sheet", { timeout: 120_000 }, async () => {
  for (const [width, height] of [[320, 568], [412, 915]]) {
    const page = await phone(width, height, false);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    try {
      await signIn(page, "Alex");
      await openPlanSheet(page);
      await page.locator("#sheet-note").fill("Tacos on the roof");
      const area = page.locator("#sheet-description");
      await area.waitFor();
      assert.equal(await page.locator("#plan-row-description .prow-label", { hasText: "Details" }).count(), 1);
      assert.equal(await area.getAttribute("maxlength"), "280");
      assert.equal(await page.locator("#admin-description").count(), 0);
      await area.fill(LONG);
      await shot(page, `add-sheet-${width}`);
      const created = page.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith("/api/plans"));
      await submitPlan(page);
      const response = await created;
      assert.equal(response.request().postDataJSON().description, LONG);
      assert.equal((await response.json()).plan.description, LONG);

      const desc = page.locator(".card-plan .plan-desc");
      await desc.waitFor();
      assert.match((await desc.textContent()) ?? "", /^Meet at the side door/);
      await desc.scrollIntoViewIfNeeded();
      await shot(page, `card-${width}`);

      await desc.click({ position: { x: 10, y: 5 } });
      assert.equal(await desc.getAttribute("aria-expanded"), "true");
      assert.equal(await page.getByRole("dialog").count(), 0, "tapping the description opens no dialog");

      await page.locator(".card-plan").getByRole("heading", { name: "Tacos on the roof" }).click();
      const people = page.getByRole("dialog", { name: "People joining" });
      await people.waitFor();
      assert.equal(await people.locator(".detail-desc").count(), 0, "the description stays on the card");
      await people.locator(".sheet-close").click();
      await people.waitFor({ state: "detached" });

      await page.locator(".card-plan").getByRole("button", { name: /^More for / }).click();
      await page.getByRole("menuitem", { name: "Edit" }).click();
      const edit = page.locator("#admin-description");
      await edit.waitFor();
      assert.equal(await edit.inputValue(), LONG);
      await shot(page, `edit-sheet-${width}`);
      assert.deepEqual(errors, []);
    } finally {
      await page.context().close();
    }
  }
});

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

async function phone(width: number, height: number, mockViewport: boolean) {
  const context = await hangry.browser.newContext({
    viewport: { width, height },
    isMobile: true,
    hasTouch: true,
    userAgent: CHROME_UA,
  });
  if (mockViewport) await context.addInitScript(vvMock);
  await context.route("**/api/geocode?**", (route) => route.fulfill({ json: { results: [], place: "", area: "" } }));
  await context.route(/arcgisonline|tile\.openstreetmap|basemaps\.cartocdn/, (route) => route.abort());
  return context.newPage();
}

async function dismiss(page: Page) {
  const later = page.locator(".sheet button.btn.ghost", { hasText: "Not now" });
  if (await later.waitFor({ timeout: 1500 }).then(() => true).catch(() => false)) await later.click();
}

async function signIn(page: Page, name: string) {
  await page.goto(hangry.baseUrl);
  await page.locator("#name").fill(name);
  await page.locator("#email").fill(testEmail());
  await page.getByRole("button", { name: "Continue" }).click();
  await dismiss(page);
  await page.locator("#circle-name").fill("friends");
  await page.getByRole("button", { name: "Create circle" }).click();
  await dismiss(page);
  await page.getByRole("button", { name: "Let friends know you're free now" }).waitFor();
}

async function addPlan(page: Page, note: string) {
  const token = await page.evaluate(() => localStorage.getItem("fn_token"));
  const made = await fetch(`${hangry.baseUrl}/api/plans`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ note, place: "jomi Bagel Deli", lat: 48.7705, lng: 9.1655, precise: true, time: "19:30" }),
  });
  assert.equal(made.status, 201);
  await page.reload();
  await dismiss(page);
  await page.getByRole("heading", { name: note }).waitFor();
}
