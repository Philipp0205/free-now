import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { skipWhatsNew } from "./whats-new-seen.js";
import { UA, useHangry } from "./harness.js";
import { testEmail } from "../http.js";
import { seedChat } from "./heat-seed.js";

// Fake people only. Screenshots go to test/ui/screenshots/mascot-alive (gitignored).
const SHOT_DIR = path.resolve("test/ui/screenshots/mascot-alive/");
const NAME = "Let friends know you're free now";
const hangry = useHangry({ tz: "UTC" });
const call = hangry.call;

const iso = (offsetDays: number) => new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);

async function fakeHost() {
  const me = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Taco" });
  const { circle } = await call("POST", "/api/circles", me.token, { name: "Taco circle" });
  // A circle at heat 0 naps (cosy). A few chat lines warm it to Mild, so the by-day moods below show.
  seedChat(hangry.db, circle.id, me.user.id, 30);
  return { token: me.token as string, circleId: circle.id as string, code: circle.inviteCode as string };
}

/** The Now screen as a phone, with the browser clock set to `hour` o'clock UTC today. */
async function phone(who: { token: string; circleId: string }, hour: number, reducedMotion: "reduce" | "no-preference" = "no-preference") {
  const context = await hangry.browser.newContext({
    viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, userAgent: UA, timezoneId: "UTC", reducedMotion,
  });
  await skipWhatsNew(context);
  await context.addInitScript(([value, circle]) => {
    localStorage.setItem("fn_install_later", String(Date.now()));
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_circle", circle);
  }, [who.token, who.circleId]);
  const page = await context.newPage();
  await page.clock.install({ time: new Date(`${iso(0)}T${String(hour).padStart(2, "0")}:00:00Z`) });
  await page.goto(hangry.baseUrl);
  await page.getByRole("button", { name: NAME }).waitFor();
  return page;
}

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.locator(".orb.taco-shell").screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

const opacity = (page: Page, selector: string) =>
  page.locator(`.orb.taco-shell ${selector}`).first().evaluate((node) => getComputedStyle(node).opacity);
const mood = (page: Page, name: string) => page.locator(`.orb.taco-shell.mood-${name}`).waitFor({ timeout: 8000 });
const center = async (page: Page) => {
  const handle = await page.waitForFunction(() => {
    const rect = document.querySelector(".orb.taco-shell")?.getBoundingClientRect();
    return rect && rect.width && rect.height ? { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 } : null;
  });
  return handle.jsonValue();
};

test("moods: sleepy at night, hungry by day, excited with a plan today", { timeout: 90_000 }, async () => {
  const who = await fakeHost();
  const night = await phone(who, 2);
  try {
    await mood(night, "sleepy");
    assert.equal(await opacity(night, ".t-eyes-closed"), "1");
    assert.equal(await opacity(night, ".t-eyes-dots"), "0");
    await shot(night, "sleepy");
  } finally { await night.context().close(); }
  const day = await phone(who, 14);
  try {
    await mood(day, "hungry");
    assert.equal(await opacity(day, ".t-eyes-closed"), "0");
    // From heat 1 up the stage face (smile) replaces the dot eyes; the drool still shows on top.
    assert.equal(await opacity(day, ".t-eyes-dots"), "0");
    assert.equal(await opacity(day, ".t-joy"), "1");
    assert.equal(await opacity(day, ".t-m-hungry"), "1");
    await shot(day, "hungry");
  } finally { await day.context().close(); }
  await call("POST", "/api/plans", who.token, { note: "Tacos", date: iso(0) });
  const busy = await phone(who, 14);
  try {
    await mood(busy, "excited");
    assert.equal(await opacity(busy, ".t-eyes-big"), "1");
    assert.equal(await opacity(busy, ".t-m-wide"), "1");
    await shot(busy, "excited");
  } finally { await busy.context().close(); }
});

test("a tap still opens the free sheet and wobbles the taco", { timeout: 60_000 }, async () => {
  const page = await phone(await fakeHost(), 14);
  try {
    await page.getByRole("button", { name: NAME }).click();
    await page.locator("form.sheet").waitFor();
    await page.waitForFunction(() => getComputedStyle(document.querySelector(".taco-shell .t-fx")!).animationName === "taco-wobble");
  } finally { await page.context().close(); }
});

test("a long press pets the taco and does not open the sheet", { timeout: 60_000 }, async () => {
  const page = await phone(await fakeHost(), 14);
  try {
    const { x, y } = await center(page);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.locator(".orb.taco-shell.fx-pet").waitFor({ timeout: 3000 });
    assert.equal(await opacity(page, ".t-eyes-closed"), "1");
    assert.equal(await opacity(page, ".t-eyes-dots"), "0");
    await shot(page, "petted");
    await page.mouse.up();
    await page.waitForTimeout(600);
    assert.equal(await page.locator("form.sheet").count(), 0, "the sheet stayed closed");
    await page.getByRole("button", { name: NAME }).click();
    await page.locator("form.sheet").waitFor();
  } finally { await page.context().close(); }
});

test("a touch hold stroking back and forth across the taco pets it and does not open the sheet", { timeout: 60_000 }, async () => {
  const page = await phone(await fakeHost(), 14);
  try {
    const { x, y } = await center(page);
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: string, px: number) =>
      cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: px, y }] });
    await touch("touchStart", x);
    for (let i = 0; i < 14; i++) {
      await touch("touchMove", x + (i % 2 ? -30 : 30));
      await page.waitForTimeout(50);
    }
    await page.locator(".orb.taco-shell.fx-pet").waitFor({ timeout: 3000 });
    await shot(page, "petted-touch-stroke");
    await touch("touchEnd", x);
    await page.waitForTimeout(600);
    assert.equal(await page.locator("form.sheet").count(), 0, "the sheet stayed closed");
  } finally { await page.context().close(); }
});

test("a touch that slides off the taco before the hold does not pet", { timeout: 60_000 }, async () => {
  const page = await phone(await fakeHost(), 14);
  try {
    const { x, y } = await center(page);
    const box = (await page.getByRole("button", { name: NAME }).boundingBox())!;
    const cdp = await page.context().newCDPSession(page);
    const send = (type: string, px: number, py: number) =>
      cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: px, y: py }] });
    await send("touchStart", x, y);
    await page.waitForTimeout(100);
    await send("touchMove", box.x + box.width + 40, y);
    await page.waitForTimeout(800);
    assert.equal(await page.locator(".orb.taco-shell.fx-pet").count(), 0, "not petted");
    await send("touchEnd", x, y);
  } finally { await page.context().close(); }
});

test("a quick touch tap still opens the free sheet", { timeout: 60_000 }, async () => {
  const page = await phone(await fakeHost(), 14);
  try {
    const { x, y } = await center(page);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.locator("form.sheet").waitFor();
    assert.equal(await page.locator(".orb.taco-shell.fx-pet").count(), 0);
  } finally { await page.context().close(); }
});

test("while a finger is down the eyes lean toward it, and ease back on release", { timeout: 60_000 }, async () => {
  const page = await phone(await fakeHost(), 14);
  try {
    const eye = () => page.locator(".orb.taco-shell .t-face").evaluate((node) => [node.style.getPropertyValue("--eye-x"), node.style.getPropertyValue("--eye-y")].map(Number));
    const { x, y } = await center(page);
    await page.mouse.move(x - 60, y + 100);
    await page.mouse.down();
    await page.mouse.move(x - 50, y + 110);
    await page.waitForFunction(() => Number(document.querySelector<SVGGElement>(".taco-shell .t-face")!.style.getPropertyValue("--eye-x")) !== 0);
    const [ex, ey] = await eye();
    assert.ok(Math.hypot(ex, ey) > 0.5 && Math.hypot(ex, ey) <= 3.01, `eyes moved ${ex},${ey}`);
    await shot(page, "eyes-follow");
    await page.mouse.up();
    await page.waitForFunction(() => document.querySelector<SVGGElement>(".taco-shell .t-face")!.style.getPropertyValue("--eye-x") === "0");
  } finally { await page.context().close(); }
});

test("reduced motion: static faces and nothing animates in the art", { timeout: 60_000 }, async () => {
  const page = await phone(await fakeHost(), 14, "reduce");
  try {
    await mood(page, "hungry");
    await page.getByRole("button", { name: NAME }).click();
    await page.locator("form.sheet").waitFor();
    const running = await page.locator(".orb.taco-shell .t-art, .orb.taco-shell .t-art *").evaluateAll(
      (nodes) => nodes.filter((node) => getComputedStyle(node).animationName !== "none").length);
    assert.equal(running, 0);
    assert.equal(await page.locator(".orb.taco-shell.fx-wobble").count(), 0);
    assert.equal(await opacity(page, ".t-joy"), "1", "the stage face stays under reduced motion");
    await shot(page, "hungry-reduced-motion");
  } finally { await page.context().close(); }
});

test("a plan that is cancelled before it starts makes the taco sad", { timeout: 60_000 }, async () => {
  const who = await fakeHost();
  const { plan } = await call("POST", "/api/plans", who.token, { note: "Ramen", time: "19:00", date: iso(1) });
  const page = await phone(who, 14);
  try {
    await page.getByText("Ramen").first().waitFor();
    await call("DELETE", `/api/plans/${plan.id}`, who.token);
    await mood(page, "sad");
    assert.equal(await opacity(page, ".t-m-sad"), "1");
    assert.equal(await page.locator(".orb.taco-shell .t-tear").evaluate((node) => getComputedStyle(node).animationName), "taco-tear");
    await shot(page, "sad");
  } finally { await page.context().close(); }
});

test("when every invitee of a private plan says in, the taco dances with confetti", { timeout: 60_000 }, async () => {
  const who = await fakeHost();
  const bea = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Bea", code: who.code });
  hangry.confirmEmails();
  const { plan } = await call("POST", "/api/plans", who.token, { note: "Taco night", time: "20:00", date: iso(1), invitees: [bea.user.id] });
  const page = await phone(who, 14);
  try {
    await page.getByText("Taco night").first().waitFor();
    assert.equal(await page.locator(".orb.taco-shell.fx-dance").count(), 0);
    await call("POST", `/api/plans/${plan.id}/reply`, bea.token, { reply: "in" });
    await page.locator(".orb.taco-shell.fx-dance").waitFor({ timeout: 8000 });
    assert.ok(await page.locator(".rsvp-taco").count() >= 1, "confetti plays");
    await shot(page, "dance");
  } finally { await page.context().close(); }
});
