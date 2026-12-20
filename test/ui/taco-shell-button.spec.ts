import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { skipWhatsNew } from "./whats-new-seen.js";
import { UA as CHROME_UA, useHangry } from "./harness.js";
import { testEmail } from "../http.js";

const SHOT_DIR = path.resolve("test/ui/screenshots/taco-noto/");
const NAME = "Let friends know you're free now";
const PARTS = [".t-body", ".t-arm", ".t-z", ".t-sparkle", ".t-art"];

const hangry = useHangry({ tz: "UTC" });

/** Fake user made over the API, in a fresh circle. */
async function fakeUser() {
  const start = await fetch(`${hangry.baseUrl}/api/auth/start`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: testEmail(), name: "Taco" }),
  });
  const me = await start.json();
  const made = await fetch(`${hangry.baseUrl}/api/circles`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${me.token}` },
    body: JSON.stringify({ name: "Taco circle" }),
  });
  const { circle } = await made.json();
  return { token: me.token as string, circleId: circle.id as string };
}

/** The Now screen as a phone. The clock is set to 02:00 UTC: at night the idle taco is asleep (by day it is awake, see mascot-alive.spec.ts). */
async function phone(who: { token: string; circleId: string }, reducedMotion: "reduce" | "no-preference") {
  const context = await hangry.browser.newContext({
    viewport: { width: 360, height: 740 },
    isMobile: true,
    hasTouch: true,
    userAgent: CHROME_UA,
    timezoneId: "UTC",
    reducedMotion,
  });
  await skipWhatsNew(context);
  await context.addInitScript(([value, circle]) => {
    localStorage.setItem("fn_install_later", String(Date.now()));
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_circle", circle);
  }, [who.token, who.circleId]);
  const page = await context.newPage();
  await page.clock.install({ time: new Date(`${new Date().toISOString().slice(0, 10)}T02:00:00Z`) });
  await page.goto(hangry.baseUrl);
  await page.getByRole("button", { name: NAME }).waitFor();
  return page;
}

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.locator(".orb.taco-shell").screenshot({ path: path.join(SHOT_DIR, `${name}-button.png`) });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

const css = (page: Page, selector: string, prop: "opacity" | "animationName" | "transform") =>
  page.locator(`.orb.taco-shell ${selector}`).first().evaluate((node, p) => getComputedStyle(node)[p as "opacity"], prop);

/** Go free through the sheet so the button is rebuilt with .live. */
async function goFree(page: Page) {
  await page.getByRole("button", { name: NAME }).click();
  await page.locator("form.sheet").waitFor();
  await page.locator("#sheet-note").fill("Tacos");
  await page.locator(".sheet-dock").getByRole("button", { name: "Add plan", exact: true }).click();
  await page.locator("form.sheet").waitFor({ state: "detached" });
  await page.locator(".orb.taco-shell.live").waitFor();
}

test("idle: the taco sleeps with closed eyes, breathing and three z marks", { timeout: 60_000 }, async () => {
  const page = await phone(await fakeUser(), "no-preference");
  try {
    const button = page.getByRole("button", { name: NAME });
    assert.ok((await button.getAttribute("class"))!.split(" ").includes("taco-shell"));
    assert.equal(await page.locator(".orb.taco-shell > svg[aria-hidden='true'] .t-body .t-front").count(), 1);
    for (const hook of [".t-front", ".t-arm", ".t-face"]) assert.equal(await page.locator(`.orb.taco-shell ${hook}`).count(), 1, hook);
    assert.equal(await page.locator(".orb.taco-shell .t-sparkle").count(), 3);
    assert.equal(await page.locator(".orb.taco-shell .t-face .t-eyes-closed").count(), 1);
    const box = (await button.boundingBox())!;
    assert.ok(box.width >= 124 && box.height >= 124, `box ${box.width}x${box.height}`);
    assert.equal(await css(page, ".t-eyes-closed", "opacity"), "1");
    assert.equal(await css(page, ".t-eyes-open", "opacity"), "0");
    assert.equal(await page.locator(".orb.taco-shell .t-z").count(), 3);
    assert.equal(await css(page, ".t-body", "animationName"), "taco-breathe");
    assert.equal(await css(page, ".t-sparkle", "opacity"), "0");
    await shot(page, "idle");
  } finally {
    await page.context().close();
  }
});

test("free now: the taco wakes up, opens its eyes, waves, and sleeps again on End", { timeout: 60_000 }, async () => {
  const page = await phone(await fakeUser(), "no-preference");
  try {
    await goFree(page);
    await page.waitForFunction(() => getComputedStyle(document.querySelector(".taco-shell .t-eyes-open")!).opacity === "1");
    assert.equal(await css(page, ".t-eyes-closed", "opacity"), "0");
    assert.equal(await css(page, ".t-z", "opacity"), "0");
    assert.equal(await css(page, ".t-arm", "animationName"), "taco-wave");
    await shot(page, "free-now");
    await page.getByRole("button", { name: NAME }).click();
    await page.locator("form.sheet").getByRole("button", { name: "End", exact: true }).click();
    await page.getByRole("dialog", { name: "End this?" }).getByRole("button", { name: "End", exact: true }).click();
    await page.locator(".orb.taco-shell:not(.live)").waitFor();
    assert.equal(await css(page, ".t-eyes-closed", "opacity"), "1");
    assert.equal(await css(page, ".t-eyes-open", "opacity"), "0");
  } finally {
    await page.context().close();
  }
});

test("pressing the taco squashes it", { timeout: 60_000 }, async () => {
  const page = await phone(await fakeUser(), "no-preference");
  try {
    const box = await page.waitForFunction(() => {
      const button = document.querySelector(".orb.taco-shell");
      const rect = button?.getBoundingClientRect();
      return rect && rect.width && rect.height ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height } : null;
    }).then((handle) => handle.jsonValue());
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    assert.equal(await css(page, ".t-body", "animationName"), "taco-squash");
    await page.waitForFunction(() => getComputedStyle(document.querySelector(".taco-shell .t-body")!).transform !== "none");
    await shot(page, "pressed");
    await page.mouse.up();
  } finally {
    await page.context().close();
  }
});

test("reduced motion: nothing on the taco animates, in idle or live", { timeout: 60_000 }, async () => {
  const page = await phone(await fakeUser(), "reduce");
  try {
    for (const part of PARTS) assert.equal(await css(page, part, "animationName"), "none", `idle ${part}`);
    assert.equal(await css(page, ".t-z", "opacity"), "0.8");
    await shot(page, "idle-reduced-motion");
    await goFree(page);
    for (const part of PARTS) assert.equal(await css(page, part, "animationName"), "none", `live ${part}`);
    assert.equal(await css(page, ".t-eyes-open", "opacity"), "1");
    assert.equal(await css(page, ".t-sparkle", "opacity"), "1");
    await shot(page, "free-now-reduced-motion");
  } finally {
    await page.context().close();
  }
});
