import assert from "node:assert/strict";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { gradientClass } from "../../public/js/card-grad.js";
import { skipWhatsNew } from "./whats-new-seen.js";
import { UA as CHROME_UA, openEventsMap, useHangry } from "./harness.js";
import { testEmail } from "../http.js";
const NOTES = ["Sushi night", "Board games", "Morning run", "Rooftop drinks", "Museum trip"];

const hangry = useHangry({ tz: "UTC" });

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
  return text ? JSON.parse(text) : {};
}

function tomorrow(): string {
  return new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
}

async function phone(width: number, height: number, token: string): Promise<Page> {
  const context = await hangry.browser.newContext({
    viewport: { width, height },
    isMobile: true,
    hasTouch: true,
    userAgent: CHROME_UA,
  });
  await skipWhatsNew(context);
  await context.addInitScript((value) => {
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_install_later", String(Date.now()));
  }, token);
  await context.route("https://*.tile.openstreetmap.org/**", (route) => route.fulfill({ status: 204, body: "" }));
  return context.newPage();
}

async function dismiss(page: Page) {
  const later = page.locator(".sheet button.btn.ghost", { hasText: "Not now" });
  if (await later.waitFor({ timeout: 1500 }).then(() => true).catch(() => false)) await later.click();
}

/** plan id -> painted background of its card. */
async function backgrounds(page: Page): Promise<Record<string, { cls: string; image: string }>> {
  return page.evaluate(() => {
    const out: Record<string, { cls: string; image: string }> = {};
    for (const card of document.querySelectorAll<HTMLElement>(".card-plan[data-plan]")) {
      const bg = card.querySelector(".card-bg") as HTMLElement;
      out[card.dataset.plan || ""] = {
        cls: [...card.classList].find((name) => /^grad-\d+$/.test(name)) || "",
        image: getComputedStyle(bg).backgroundImage,
      };
    }
    return out;
  });
}

test("each plan card has its own gradient, kept after reload, and on the map; the people sheet has none", { timeout: 120_000 }, async () => {
  const host = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Hana" });
  const { circle } = await call("POST", "/api/circles", host.token, { name: "Friends" });
  const friend = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Finn", code: circle.inviteCode });
  const ids: string[] = [];
  for (const [n, note] of NOTES.entries()) {
    const body: Record<string, unknown> = { note, date: tomorrow(), time: `1${n}:30` };
    if (n === 0) Object.assign(body, { place: "Tempelhofer Feld", lat: 52.47, lng: 13.4, precise: true });
    ids.push((await call("POST", "/api/plans", host.token, body)).plan.id);
  }

  const page = await phone(360, 640, friend.token);
  try {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto(hangry.baseUrl);
    await dismiss(page);
    await page.locator(".card-plan").nth(NOTES.length - 1).waitFor();

    const first = await backgrounds(page);
    assert.deepEqual(Object.keys(first).sort(), [...ids].sort());
    for (const id of ids) {
      assert.equal(first[id].cls, gradientClass(id), `card ${id} uses its id's gradient`);
      assert.match(first[id].image, /linear-gradient/, `card ${id} paints a gradient`);
    }
    const distinct = new Set(Object.values(first).map((row) => row.image));
    assert.ok(distinct.size >= 3, `only ${distinct.size} distinct backgrounds for ${ids.length} plans`);

    // Text stays white on the card.
    const title = page.locator(".card-plan h3").first();
    assert.equal(await title.evaluate((node) => getComputedStyle(node).color), "rgb(255, 255, 255)");

    await page.reload();
    await dismiss(page);
    await page.locator(".card-plan").nth(NOTES.length - 1).waitFor();
    assert.deepEqual(await backgrounds(page), first, "same plan, same gradient after reload");

    // A light OS paints the card as paper with near-black type. The class (the stop assignment) is the same.
    await page.emulateMedia({ colorScheme: "light" });
    const light = await backgrounds(page);
    for (const id of ids) {
      assert.equal(light[id].cls, first[id].cls);
      assert.match(light[id].image, /linear-gradient/, `light OS still paints a gradient for ${id}`);
      assert.notEqual(light[id].image, first[id].image, `light OS paints paper, not the dark stops, for ${id}`);
    }
    assert.equal(await title.evaluate((node) => getComputedStyle(node).color), "rgb(22, 18, 15)", "card type is near-black on a light OS");
    await page.emulateMedia({ colorScheme: "dark" });
    assert.deepEqual(await backgrounds(page), first, "dark again: the same dark stops");
    assert.equal(await title.evaluate((node) => getComputedStyle(node).color), "rgb(255, 255, 255)", "card type is white again in dark");

    // The people sheet is plain: it does not carry the card gradient.
    await page.locator(`.card-plan[data-plan="${ids[1]}"] .card-body`).click();
    const head = page.locator(".sheet .sheet-head");
    await head.waitFor();
    assert.equal(await head.evaluate((node, cls) => node.classList.contains(cls), gradientClass(ids[1])), false);
    assert.notEqual(
      await head.evaluate((node) => getComputedStyle(node).backgroundImage),
      first[ids[1]].image,
    );
    await page.getByRole("dialog", { name: "People joining" }).locator(".sheet-close").click();
    await head.waitFor({ state: "detached" });

    // Map card for the plan with a place.
    await openEventsMap(page);
    const pin = page.locator(".leaflet-marker-icon.pin").first();
    await pin.waitFor({ timeout: 10_000 });
    await page.waitForTimeout(400);
    await pin.click();
    const card = page.locator(".map-card");
    await card.waitFor();
    assert.ok(await card.evaluate((node, cls) => node.classList.contains(cls), gradientClass(ids[0])));
    assert.equal(await card.evaluate((node) => getComputedStyle(node).backgroundImage), first[ids[0]].image);
  } finally {
    await page.context().close();
  }
});
