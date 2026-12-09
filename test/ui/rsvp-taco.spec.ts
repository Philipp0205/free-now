import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { skipWhatsNew } from "./whats-new-seen.js";
import { UA, useHangry } from "./harness.js";
import { testEmail } from "../http.js";

// Fake people only. Screenshots go to test/ui/screenshots/home-polish (gitignored).
const SHOT_DIR = path.resolve("test/ui/screenshots/home-polish");
const hangry = useHangry({ tz: "UTC" });

async function seed() {
  const host = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Hana" });
  const { circle } = await hangry.call("POST", "/api/circles", host.token, { name: "Test crew" });
  const alex = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Alex", code: circle.inviteCode });
  const { plan } = await hangry.call("POST", "/api/plans", host.token, { note: "Taco night", time: "19:00" });
  return { alex, planId: plan.id as string };
}

async function open(token: string, reducedMotion = false): Promise<Page> {
  const context = await hangry.browser.newContext({
    viewport: { width: 360, height: 760 },
    isMobile: true,
    hasTouch: true,
    userAgent: UA,
    reducedMotion: reducedMotion ? "reduce" : "no-preference",
  });
  await skipWhatsNew(context);
  await context.addInitScript((value) => {
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_installed", "1");
    localStorage.setItem("fn_install_later", String(Date.now()));
  }, token);
  const page = await context.newPage();
  await page.goto(hangry.baseUrl);
  await page.locator(".home-chips").waitFor();
  return page;
}

const chip = (page: Page, name: string) => page.locator(".home-chips").getByRole("button", { name, exact: true });
const overlays = (page: Page) => page.locator(".rsvp-taco");

/** Switching chips and back rebuilds every card, the strongest re-render the home screen has. */
async function rerender(page: Page) {
  await chip(page, "Repeating").click();
  await chip(page, "All").click();
}

test("I'm in plays one happy taco burst, and Can't make it one sad taco, never on undo", { timeout: 240_000 }, async () => {
  const { alex, planId } = await seed();
  const page = await open(alex.token);
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  try {
    const card = page.locator(`.card-plan[data-plan="${planId}"]`);
    const inBtn = card.locator(".in-toggle");
    const cantBtn = card.locator(".cant-toggle");
    await inBtn.waitFor();
    assert.equal(await overlays(page).count(), 0, "nothing before a tap");
    const before = await inBtn.boundingBox();

    await inBtn.click();
    await overlays(page).first().waitFor();
    assert.equal(await overlays(page).count(), 1, "exactly one overlay per tap");
    const info = await overlays(page).evaluate((node) => {
      const box = node.getBoundingClientRect();
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      return {
        hidden: node.getAttribute("aria-hidden"),
        events: getComputedStyle(node).pointerEvents,
        position: getComputedStyle(node).position,
        child: getComputedStyle(node.querySelector(".rt-p")!).pointerEvents,
        tacos: node.querySelectorAll(".rt-taco").length,
        sparks: node.querySelectorAll(".rt-spark").length,
        intercepts: Boolean(hit?.closest(".rsvp-taco")),
        happy: node.classList.contains("rsvp-taco-happy"),
      };
    });
    assert.deepEqual({ ...info, sparks: info.sparks > 2 }, { hidden: "true", events: "none", position: "fixed", child: "none", tacos: 5, sparks: true, intercepts: false, happy: true });
    await page.screenshot({ path: path.join(SHOT_DIR, "taco-happy-360.png") });
    await page.waitForTimeout(250);
    await rerender(page);
    assert.ok((await overlays(page).count()) <= 1, "a re-render does not add a second overlay");
    await overlays(page).first().waitFor({ state: "detached", timeout: 1500 });
    assert.equal(await inBtn.getAttribute("aria-pressed"), "true", "the RSVP landed");
    assert.equal(await inBtn.innerText(), "In ✓");
    const after = await inBtn.boundingBox();
    assert.equal(Math.round(after!.width), Math.round(before!.width), "the button keeps its size");

    await rerender(page);
    await page.waitForTimeout(300);
    assert.equal(await overlays(page).count(), 0, "a re-render never replays it");

    await inBtn.click();
    await page.waitForTimeout(350);
    assert.equal(await overlays(page).count(), 0, "undo plays nothing");
    await page.waitForFunction((id) => document.querySelector(`.card-plan[data-plan="${id}"] .in-toggle`)?.getAttribute("aria-pressed") === "false", planId);

    await cantBtn.click();
    await overlays(page).first().waitFor();
    assert.equal(await overlays(page).count(), 1);
    assert.ok(await overlays(page).evaluate((node) => node.classList.contains("rsvp-taco-sad") && node.querySelectorAll(".rt-tear").length === 1));
    await page.waitForTimeout(220);
    await page.screenshot({ path: path.join(SHOT_DIR, "taco-sad-360.png") });
    await overlays(page).first().waitFor({ state: "detached", timeout: 1500 });
    assert.equal(await cantBtn.innerText(), "Can't ✓");
    assert.equal(await cantBtn.getAttribute("aria-pressed"), "true");

    await rerender(page);
    await page.waitForTimeout(300);
    assert.equal(await overlays(page).count(), 0, "no replay after a re-render");
    await cantBtn.click();
    await page.waitForTimeout(350);
    assert.equal(await overlays(page).count(), 0, "undoing Can't plays nothing");
    await page.waitForFunction((id) => document.querySelector(`.card-plan[data-plan="${id}"] .cant-toggle`)?.getAttribute("aria-pressed") === "false", planId);
  } finally {
    await page.context().close();
  }
  assert.deepEqual(errors, []);
});

test("the overlay never takes a tap: a second button press goes straight through", { timeout: 120_000 }, async () => {
  const { alex, planId } = await seed();
  const page = await open(alex.token);
  try {
    const card = page.locator(`.card-plan[data-plan="${planId}"]`);
    await card.locator(".in-toggle").click();
    await overlays(page).first().waitFor();
    // Can't sits right next to I'm in, under the burst.
    await card.locator(".cant-toggle").click({ timeout: 800 });
    await page.waitForFunction((id) => document.querySelector(`.card-plan[data-plan="${id}"] .cant-toggle`)?.getAttribute("aria-pressed") === "true", planId);
  } finally {
    await page.context().close();
  }
});

test("with reduced motion no overlay is created, and the RSVP still lands", { timeout: 120_000 }, async () => {
  const { alex, planId } = await seed();
  const page = await open(alex.token, true);
  try {
    const card = page.locator(`.card-plan[data-plan="${planId}"]`);
    await card.locator(".in-toggle").click();
    await page.waitForFunction((id) => document.querySelector(`.card-plan[data-plan="${id}"] .in-toggle`)?.getAttribute("aria-pressed") === "true", planId);
    assert.equal(await overlays(page).count(), 0);
    await card.locator(".cant-toggle").click();
    await page.waitForFunction((id) => document.querySelector(`.card-plan[data-plan="${id}"] .cant-toggle`)?.getAttribute("aria-pressed") === "true", planId);
    await page.waitForTimeout(300);
    assert.equal(await overlays(page).count(), 0);
  } finally {
    await page.context().close();
  }
});
