import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { skipWhatsNew } from "./whats-new-seen.js";
import { UA as CHROME_UA, useHangry } from "./harness.js";
import { testEmail } from "../http.js";

const SHOT_DIR = path.resolve("test/ui/screenshots/taco-shell-button/");
const NAME = "Let friends know you're free now";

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
  await page.goto(hangry.baseUrl);
  await page.getByRole("button", { name: NAME }).waitFor();
  return page;
}

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

const fillOpacity = (page: Page) => page.locator(".orb.taco-shell .t-fill").evaluate((node) => getComputedStyle(node).opacity);

test("the Now button is the taco shell: idle, opens the sheet, fills up when free", { timeout: 60_000 }, async () => {
  const page = await phone(await fakeUser(), "no-preference");
  try {
    const button = page.getByRole("button", { name: NAME });
    assert.ok((await button.getAttribute("class"))!.split(" ").includes("taco-shell"));
    assert.equal(await page.locator(".orb.taco-shell > svg[aria-hidden='true'] .t-fill").count(), 1);
    const box = (await button.boundingBox())!;
    assert.ok(box.width >= 124 && box.height >= 124, `box ${box.width}x${box.height}`);
    assert.equal(await fillOpacity(page), "0");
    await shot(page, "idle");
    await button.click();
    await page.locator("form.sheet").waitFor();
    await page.locator("#sheet-note").fill("Tacos");
    await page.locator(".sheet-dock").getByRole("button", { name: "I'm free", exact: true }).click();
    await page.locator("form.sheet").waitFor({ state: "detached" });
    await page.locator(".orb.taco-shell.live").waitFor();
    await page.waitForFunction(() => getComputedStyle(document.querySelector(".taco-shell .t-fill")!).opacity === "1");
    await shot(page, "free-now");
  } finally {
    await page.context().close();
  }
});

test("reduced motion: pressing the shell does not wobble it", { timeout: 60_000 }, async () => {
  const page = await phone(await fakeUser(), "reduce");
  try {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const button = page.getByRole("button", { name: NAME });
    const box = (await button.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    const state = await page.locator(".orb.taco-shell .t-shell").evaluate((node) => {
      const style = getComputedStyle(node);
      return { name: style.animationName, transform: style.transform };
    });
    assert.equal(state.name, "none");
    assert.equal(state.transform, "none");
    await shot(page, "pressed-reduced-motion");
    await page.mouse.up();
  } finally {
    await page.context().close();
  }
});

test("pressing the shell wobbles it", { timeout: 60_000 }, async () => {
  const page = await phone(await fakeUser(), "no-preference");
  try {
    const button = page.getByRole("button", { name: NAME });
    const box = (await button.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    assert.equal(await page.locator(".orb.taco-shell .t-shell").evaluate((node) => getComputedStyle(node).animationName), "taco-wobble");
    await shot(page, "pressed");
    await page.mouse.up();
  } finally {
    await page.context().close();
  }
});
