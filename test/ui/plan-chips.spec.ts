import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { addDays, shortDate } from "../../public/js/when.js";
import { skipWhatsNew } from "./whats-new-seen.js";
import { openAddChip, openChipField, openWhenPanel } from "./plan-sheet.js";
import { UA, dismissPaymentReminder, useHangry } from "./harness.js";
import { testEmail } from "../http.js";

// The Plan sheet with quick-add chips. Fake people and places only. Screenshots go to
// test/ui/screenshots/plan-chips (gitignored).
const SHOT_DIR = path.resolve("test/ui/screenshots/plan-chips");
const hangry = useHangry({ tz: "UTC" });
const { call } = hangry;
const SCHEMES = ["dark", "light"] as const;
const SIZES_UNDER_TEST = [[320, 568], [412, 915]] as const;
const HIT = { name: "Kino Lumen", address: "Fake Strasse 4", lat: 48.7674, lng: 9.1708, distanceM: 400 };
const today = () => new Date().toISOString().slice(0, 10);
const weekday = (iso: string) => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date(`${iso}T00:00:00Z`).getUTCDay()];
const tileName = (iso: string) => `${weekday(iso)} ${Number(iso.slice(8))}`;

async function seed() {
  const host = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Hana" });
  const { circle } = await call("POST", "/api/circles", host.token, { name: "Chips" });
  hangry.confirmEmails();
  return { host, circle };
}

async function open(width: number, height: number, scheme: (typeof SCHEMES)[number], token: string, circleId: string): Promise<Page> {
  const context = await hangry.browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, userAgent: UA, colorScheme: scheme });
  await skipWhatsNew(context);
  await context.addInitScript(([value, circle]) => {
    localStorage.setItem("fn_install_later", String(Date.now()));
    localStorage.setItem("fn_installed", "1");
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_circle", circle);
  }, [token, circleId]);
  await context.route(/arcgisonline|tile\.openstreetmap|basemaps\.cartocdn|protomaps|\.pmtiles/, (route) => route.fulfill({ status: 204, body: "" }));
  const page = await context.newPage();
  await page.route("**/api/geocode?**", (route) => route.fulfill({ json: { results: [HIT] } }));
  await page.goto(hangry.baseUrl);
  await page.getByRole("heading", { name: "Now", exact: true, level: 1 }).waitFor();
  await dismissPaymentReminder(page);
  return page;
}

async function shot(page: Page, name: string, scheme: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}-${scheme}-w${page.viewportSize()!.width}.png`) });
}

/** Orb, then Plan for another day: the Plan sheet with every chip closed. */
async function openSheet(page: Page) {
  await page.getByRole("button", { name: "Let friends know you're free now" }).click();
  await page.locator("form.sheet").getByRole("button", { name: "Plan for another day" }).click();
  await page.locator("#plan-chip-date").waitFor();
}

/** Elements of the sheet that stick out past the left or right edge of the phone. */
async function overflowing(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const wide = window.innerWidth;
    const bad = [...document.querySelectorAll(".sheet *")].filter((node) => {
      const box = node.getBoundingClientRect();
      return box.width > 0 && (box.right > wide + 0.5 || box.left < -0.5);
    });
    const scroll = document.querySelector(".sheet-scroll");
    const names = bad.map((node) => `${node.tagName.toLowerCase()}.${(node as HTMLElement).className}#${node.id}`);
    if (scroll && scroll.scrollWidth > scroll.clientWidth + 1) names.push(`sheet-scroll ${scroll.scrollWidth}>${scroll.clientWidth}`);
    return names;
  });
}

async function createdPlan(page: Page, submit: () => Promise<void>) {
  const created = page.waitForResponse((response) => response.url().endsWith("/api/plans") && response.request().method() === "POST");
  await submit();
  const response = await created;
  assert.equal(response.status(), 201);
  return response.request().postDataJSON();
}

const addPlan = (page: Page) => () => page.locator(".sheet-dock").getByRole("button", { name: "Add plan" }).click();

for (const scheme of SCHEMES) {
  for (const [width, height] of SIZES_UNDER_TEST) {
    test(`quick-add chips build a plan at ${width}x${height} in ${scheme}`, { timeout: 120_000 }, async () => {
      const { host, circle } = await seed();
      const page = await open(width, height, scheme, host.token, circle.id);
      try {
        const tomorrow = addDays(today(), 1);
        const title = `Kino: Dune 3 ${width}${scheme}`;
        await openSheet(page);
        assert.equal(await page.evaluate(() => document.activeElement?.id), "sheet-note", "the title is focused");
        assert.equal((await page.locator(".sheet h2").innerText()).trim(), "New plan");
        const nameBox = page.getByRole("textbox", { name: "Plan name" });
        assert.equal(await nameBox.getAttribute("placeholder"), "Name your plan");
        assert.equal(await nameBox.getAttribute("maxlength"), "80");
        assert.equal(await page.locator("#plan-chip-category").innerText(), "Category");
        await shot(page, "default", scheme);

        await nameBox.fill(title);
        const category = page.locator("#plan-chip-category");
        assert.match(await category.innerText(), /^🎭 culture\s+AUTO$/);
        assert.equal((await category.locator(".pchip-auto").innerText()).trim(), "AUTO");

        await page.locator("#plan-chip-date").click();
        const merged = page.locator("#plan-chip-when");
        assert.equal(await merged.getAttribute("aria-expanded"), "true");
        assert.ok((await merged.evaluate((node) => getComputedStyle(node).boxShadow)) !== "none", "the merged chip has the pink outline");
        const panel = page.locator("#plan-when-panel");
        await panel.getByRole("button", { name: tileName(tomorrow), exact: true }).click();
        assert.equal(await panel.getByRole("button", { name: tileName(tomorrow), exact: true }).getAttribute("aria-pressed"), "true");
        await panel.getByRole("button", { name: "20:00", exact: true }).click();
        assert.equal(await panel.getByRole("button", { name: "20:00", exact: true }).getAttribute("aria-pressed"), "true");
        assert.equal((await merged.innerText()).trim(), `${shortDate(tomorrow, today())} · 20:00`);
        for (const tile of await panel.getByRole("button").all()) {
          const box = await tile.boundingBox();
          assert.ok(box && box.height >= 44, `tile ${await tile.getAttribute("aria-label")} is ${box?.height} tall`);
        }
        assert.deepEqual(await overflowing(page), [], "nothing overflows with the When panel open");
        await shot(page, "when-panel", scheme);
        await merged.click();
        assert.equal((await page.locator("#plan-chip-date").innerText()).trim(), shortDate(tomorrow, today()));
        assert.equal((await page.locator("#plan-chip-time").innerText()).trim(), "20:00");

        await openChipField(page, "place");
        await page.locator(".sheet button.where-row").click();
        await page.locator("#where-query").fill("Kino");
        await page.locator(".where-hit").click();
        assert.equal((await page.locator("#plan-chip-place").innerText()).trim(), HIT.name);

        await openAddChip(page, "Note");
        await page.locator("#sheet-description").fill("Popcorn on me");
        await openAddChip(page, "End time");
        await page.locator("#free-end-time").fill("22:30");
        for (const name of ["Note", "End time"]) assert.equal(await page.getByRole("button", { name, exact: true }).getAttribute("aria-expanded"), "true", `${name} is expanded`);
        assert.match(await page.locator("#plan-add-note").getAttribute("class") ?? "", /\bon\b/, "an added field makes its chip selected");
        assert.equal((await page.locator("#plan-add-who").innerText()).trim(), "Everyone");
        assert.deepEqual(await overflowing(page), [], "nothing overflows with the fields open");
        await shot(page, "fields", scheme);

        const posted = await createdPlan(page, addPlan(page));
        assert.equal(posted.note, title);
        assert.equal(posted.date, tomorrow);
        assert.equal(posted.time, "20:00");
        assert.equal(posted.place, HIT.name);
        assert.equal(posted.description, "Popcorn on me");
        assert.equal(posted.category, null, "the category stays on Auto");
        assert.equal(posted.endsAt, "22:30");
        await page.locator("form.sheet").waitFor({ state: "detached" });
        const card = page.locator(".card-plan", { hasText: title });
        await card.waitFor();
        const text = await card.innerText();
        assert.match(text, /20:00/);
        assert.ok(text.includes(HIT.name), text);
        await shot(page, "card", scheme);
      } finally {
        await page.context().close();
      }
    });
  }
}

test("Any time, Custom time and the Pick date input save what they show", { timeout: 120_000 }, async () => {
  const { host, circle } = await seed();
  const page = await open(320, 568, "dark", host.token, circle.id);
  try {
    await openSheet(page);
    await page.locator("#sheet-note").fill("Spieleabend Any");
    assert.match(await page.locator("#plan-chip-category").innerText(), /^🎲 games\s+AUTO$/);
    assert.equal((await page.locator("#plan-chip-time").innerText()).trim(), "Any time");
    await openWhenPanel(page);
    const panel = page.locator("#plan-when-panel");
    await panel.getByRole("button", { name: "18:00", exact: true }).click();
    assert.equal((await page.locator("#plan-chip-when").innerText()).trim().endsWith("18:00"), true);
    await panel.getByRole("button", { name: "Any time", exact: true }).click();
    assert.equal(await panel.getByRole("button", { name: "Any time", exact: true }).getAttribute("aria-pressed"), "true");
    assert.equal((await page.locator("#plan-chip-when").innerText()).trim().endsWith("Any time"), true);
    const anyTime = await createdPlan(page, addPlan(page));
    assert.equal(anyTime.time, null);
    assert.equal(anyTime.date, addDays(today(), 3), "the default day is three days out");
    await page.locator("form.sheet").waitFor({ state: "detached" });
    await page.locator(".card-plan", { hasText: "Spieleabend Any" }).waitFor();

    await openSheet(page);
    await page.locator("#sheet-note").fill("Spieleabend Custom");
    await openWhenPanel(page);
    const far = addDays(today(), 20);
    await panel.getByRole("button", { name: "Custom", exact: true }).click();
    await page.locator("#plan-time").fill("17:45");
    assert.equal(await panel.getByRole("button", { name: "Custom", exact: true }).getAttribute("aria-pressed"), "true");
    assert.ok((await page.locator("#plan-chip-when").innerText()).trim().endsWith("17:45"));
    await panel.getByRole("button", { name: "Pick date", exact: true }).click();
    const date = page.locator("#plan-date");
    assert.equal(await date.getAttribute("min"), today());
    assert.equal(await date.getAttribute("max"), addDays(today(), 365));
    await date.fill(far);
    const pick = panel.getByRole("button", { name: "Pick date", exact: true });
    assert.equal(await pick.getAttribute("aria-pressed"), "true", "a date past the 4 tiles selects Pick");
    assert.equal((await pick.innerText()).trim(), shortDate(far, far).slice(4));
    assert.deepEqual(await overflowing(page), []);
    await shot(page, "pick-custom", "dark");
    const custom = await createdPlan(page, addPlan(page));
    assert.equal(custom.date, far);
    assert.equal(custom.time, "17:45");
  } finally {
    await page.context().close();
  }
});

test("the sheet offers Free now instead, and Share my location is a pressed chip that is remembered", { timeout: 90_000 }, async () => {
  const { host, circle } = await seed();
  const page = await open(360, 640, "dark", host.token, circle.id);
  try {
    await openSheet(page);
    const share = page.getByRole("button", { name: "Share my location", exact: true });
    assert.equal(await share.getAttribute("aria-pressed"), "false");
    await share.click();
    assert.equal(await share.getAttribute("aria-pressed"), "true");
    assert.equal(await page.evaluate(() => localStorage.getItem("fn_share_location")), "1");
    await share.click();
    assert.equal(await page.evaluate(() => localStorage.getItem("fn_share_location")), "0");
    await page.getByRole("button", { name: "I'm free now instead" }).click();
    await page.locator("form.sheet .segment").getByRole("button", { name: "Now", exact: true }).waitFor();
    assert.equal(await page.locator("#plan-chip-date").count(), 0);
    assert.equal((await page.locator(".sheet h2").innerText()).trim(), "Free now");
  } finally {
    await page.context().close();
  }
});

test("an empty date is refused by opening the When panel", { timeout: 90_000 }, async () => {
  const { host, circle } = await seed();
  const page = await open(360, 640, "dark", host.token, circle.id);
  try {
    await openSheet(page);
    await openWhenPanel(page);
    await page.getByRole("button", { name: "Pick date", exact: true }).click();
    await page.locator("#plan-date").fill("");
    await page.locator("#plan-chip-when").click();
    assert.equal((await page.locator("#plan-chip-date").innerText()).trim(), "Pick date");
    await page.locator(".sheet-dock").getByRole("button", { name: "Add plan" }).click();
    await page.locator("#plan-when-panel").waitFor();
    await page.getByText("Pick a date from today on.").waitFor();
  } finally {
    await page.context().close();
  }
});
