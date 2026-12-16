import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import type { Locator, Page } from "playwright-core";
import { SIZES, UA, openYou, testEmail, useHangry } from "./harness.js";
import { seedMeetups } from "./heat-seed.js";
import { skipWhatsNew } from "./whats-new-seen.js";

// Fake people only. Screenshots go to test/ui/screenshots/circle-heat (gitignored).
const SHOT_DIR = path.resolve("test/ui/screenshots/circle-heat");
const NAME = "Let friends know you're free now";
const hangry = useHangry({ tz: "UTC" });

type Who = { token: string; id: string };
type Circle = { circleId: string; ana: Who; bea: Who; cy: Who; dan: Who };

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, name), animations: "disabled" });
}

async function member(name: string, code?: string): Promise<Who & { circleId: string }> {
  const made = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name, code });
  const circle = code ? undefined : (await hangry.call("POST", "/api/circles", made.token, { name: "Heat friends" })).circle;
  return { token: made.token, id: made.user.id, circleId: circle?.id };
}

/** Ana's circle with Bea, Cy and Dan, and `meetups` happened meetups hosted by Bea with Cy and Dan in. */
async function circle(meetups: number): Promise<Circle> {
  const ana = await member("Ana");
  const code = (await hangry.call("GET", "/api/me", ana.token)).circle.inviteCode as string;
  const [bea, cy, dan] = [await member("Bea", code), await member("Cy", code), await member("Dan", code)];
  seedMeetups(hangry.db, ana.circleId, bea.id, [cy.id, dan.id], meetups);
  return { circleId: ana.circleId, ana, bea, cy, dan };
}

async function open(who: Who, circleId: string, size: readonly [number, number], reduced = false): Promise<Page> {
  hangry.confirmEmails();
  const context = await hangry.browser.newContext({
    viewport: { width: size[0], height: size[1] }, isMobile: size[0] < 900, hasTouch: size[0] < 900, userAgent: UA, timezoneId: "UTC",
    reducedMotion: reduced ? "reduce" : "no-preference",
  });
  await skipWhatsNew(context);
  await context.route(/arcgisonline|tile\.openstreetmap|basemaps\.cartocdn|protomaps|\.pmtiles/, (route) => route.fulfill({ status: 204, body: "" }));
  const page = await context.newPage();
  await page.goto(`${hangry.baseUrl}/robots.txt`);
  await page.evaluate(([token, id]) => {
    localStorage.setItem("fn_token", token as string);
    localStorage.setItem("fn_circle", id as string);
    localStorage.setItem("fn_install_later", String(Date.now()));
    localStorage.setItem("fn_taco_bubble", JSON.stringify({ day: "1999-01-01", count: 3 }));
  }, [who.token, circleId]);
  await page.goto(hangry.baseUrl);
  await page.getByRole("button", { name: NAME }).waitFor();
  return page;
}

const orb = (page: Page) => page.locator(".orb.taco-shell");
const meter = (page: Page) => page.getByRole("meter", { name: "Taco tummy" });
const HUNGRY = "I'm getting hungry, a meetup would fill me up";
const TEACH = /^(Meetups that happen make me happy and level me up|Plans keep me warm, showing up makes me glow|Everyone counts the same for me|I cool off when it's quiet, no grudges|Poll answers are snacks, meetups are a feast|(One more meetup this week|A couple more meetups) and I'm \S+)$/;

/** Box of a locator once it has one; a re-render can detach the node between attach and measure. */
async function boxOf(loc: Locator, what: string) {
  let box: Awaited<ReturnType<Locator["boundingBox"]>> = null;
  await expect.poll(async () => (box = await loc.boundingBox()) !== null, { timeout: 10_000, message: `${what} never got a bounding box` }).toBe(true);
  if (!box) throw new Error(`${what} never got a bounding box`);
  return box;
}

/** Hold the taco for a moment, like a long press. */
async function pet(page: Page) {
  const box = await boxOf(orb(page), "the taco");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(700);
  await page.mouse.up();
}

/** The meter fits inside the phone, right under the taco. */
async function meterFits(page: Page, width: number) {
  const box = await boxOf(meter(page), "the tummy bar");
  const taco = await boxOf(orb(page), "the taco");
  assert.ok(box.x >= 0 && box.x + box.width <= width, "the tummy bar stays on screen");
  assert.ok(box.y >= taco.y + taco.height - 12, "the tummy bar sits under the taco");
}

for (const size of SIZES) {
  test(`a quiet circle has a pale, napping taco at heat 0 (${size[0]}px)`, async () => {
    const quiet = await circle(0);
    const page = await open(quiet.ana, quiet.circleId, size);
    await expect(orb(page)).toHaveAttribute("data-heat", "0");
    await expect(orb(page)).toHaveAttribute("data-pet-mood", "sleepy");
    await expect(meter(page)).toHaveAttribute("aria-valuenow", "0");
    await meterFits(page, size[0]);
    await expect(orb(page)).toHaveClass(/mood-sleepy/);
    await expect(orb(page).locator(".t-eyes-closed")).toHaveCSS("opacity", "1");
    await expect(orb(page).locator(".t-tear")).toHaveCSS("opacity", "0");
    await expect(orb(page).locator(".t-joy, .t-heat-flame, .t-heat-spark, .t-joy-heart, .t-joy-confetti")).toHaveCount(0);
    const filter = await orb(page).locator(".t-art").evaluate((node) => getComputedStyle(node).filter);
    assert.match(filter, /saturate\(0\.45\)/, "pale and desaturated");
    await shot(page, `heat-0-${size[0]}.png`);
    await page.context().close();
  });

  test(`a busy circle has a starry taco with flames and sparkles at heat 5 and up (${size[0]}px)`, async () => {
    const busy = await circle(14);
    const page = await open(busy.ana, busy.circleId, size);
    await expect(orb(page)).toHaveAttribute("data-heat", "6");
    await expect(orb(page)).toHaveAttribute("data-pet-mood", "ecstatic");
    await expect(meter(page)).toHaveAttribute("aria-valuenow", "100");
    await meterFits(page, size[0]);
    await expect(orb(page).locator(".t-heat-flame").first()).toBeAttached();
    await expect(orb(page).locator(".t-heat-spark").first()).toBeAttached();
    await expect(orb(page).locator(".t-joy")).toHaveAttribute("data-expression", "stars");
    await expect(orb(page).locator(".t-joy-heart").first()).toBeAttached();
    await expect(orb(page)).not.toHaveClass(/mood-sad/);
    await shot(page, `heat-6-${size[0]}.png`);
    await page.context().close();
  });
}

test("heat 5 has flames too, and reduced motion keeps everything still", async () => {
  const warm = await circle(9);
  const page = await open(warm.ana, warm.circleId, SIZES[1], true);
  await expect(orb(page)).toHaveAttribute("data-heat", "5");
  expect(await orb(page).locator(".t-heat-flame").count()).toBeGreaterThan(0);
  expect(await orb(page).locator(".t-heat-spark").count()).toBeGreaterThan(0);
  const running = await orb(page).locator(".t-art, .t-art *").evaluateAll((nodes) => nodes.filter((n) => getComputedStyle(n).animationName !== "none").length);
  assert.equal(running, 0, "nothing animates under reduced motion");
  await expect(orb(page).locator(".t-heat-flame").first()).toHaveCSS("opacity", "1");
  await shot(page, "heat-5-reduced-motion.png");
  await page.context().close();
});

test("You shows the circle's taco stage, not a personal one", async () => {
  const busy = await circle(14);
  const page = await open(busy.cy, busy.circleId, SIZES[1]);
  await expect(orb(page)).toHaveAttribute("data-heat", "6");
  await openYou(page);
  // The You card shows the circle's stage (Volcán at heat 6), with its still taco art.
  await expect(page.locator(".taco-card .taco-level")).toHaveText("Volcán", { timeout: 5000 });
  await expect(page.locator(".taco-card svg.taco-still")).toHaveAttribute("data-level", "6");
  await page.context().close();
});

test("the taco talks about the circle and names the host of a good meetup", async () => {
  const busy = await circle(9);
  const page = await open(busy.ana, busy.circleId, SIZES[1]);
  const bubble = page.locator(".now-row .taco-bubble");
  await bubble.waitFor({ timeout: 6000 });
  const weekday = new Date(Date.now() - 2 * 60 * 60 * 1000).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
  const praise = `Bea got everyone out on ${weekday}`;
  // The bubble always talks and a tap skips ahead, so tap through the rotation to the praise line.
  for (let i = 0; i < 30 && (await bubble.textContent()) !== praise; i++) await bubble.dispatchEvent("click");
  await expect(bubble).toHaveText(praise);
  await shot(page, "bubble-praise.png");
  await page.context().close();
});

test("a fed circle has a happy taco with a fuller, but not full, tummy", async () => {
  const fed = await circle(2);
  const page = await open(fed.ana, fed.circleId, SIZES[0]);
  await expect(orb(page)).toHaveAttribute("data-pet-mood", "happy");
  const now = Number(await meter(page).getAttribute("aria-valuenow"));
  assert.ok(now > 45 && now < 80, `tummy ${now}`);
  await meterFits(page, SIZES[0][0]);
  await shot(page, "pet-happy-320.png");
  await page.context().close();
});

for (const reduced of [false, true]) {
  test(`a new meetup makes the taco say thanks${reduced ? " without a bounce under reduced motion" : " with one happy bounce"}; the first load is silent`, async () => {
    const group = await circle(1);
    const page = await open(group.ana, group.circleId, SIZES[1], reduced);
    await page.waitForFunction(() => localStorage.getItem("fn_taco_pet") != null, undefined, { timeout: 6000 });
    await page.waitForTimeout(2500);
    assert.equal(await page.locator(".taco-bubble", { hasText: /Fed and happy|Yum/ }).count(), 0, "nothing to react to on the first load");
    assert.equal(await orb(page).evaluate((node) => node.classList.contains("fx-dance")), false);

    seedMeetups(hangry.db, group.circleId, group.bea.id, [group.cy.id, group.dan.id], 1, 1);
    await page.reload();
    const bubble = page.locator(".now-row .taco-bubble");
    const weekday = new Date(Date.now() - 60 * 60 * 1000).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
    await expect(bubble).toHaveText(`Fed and happy after ${weekday} 🌮`, { timeout: 6000 });
    if (reduced) assert.equal(await orb(page).evaluate((node) => node.classList.contains("fx-dance")), false, "no bounce");
    else await expect(orb(page)).toHaveClass(/fx-dance/);
    await shot(page, reduced ? "pet-fed-reduced-motion.png" : "pet-fed-bounce.png");

    await expect(bubble).not.toHaveText(/Fed and happy/, { timeout: 9000 });
    await page.reload();
    await page.waitForTimeout(2500);
    assert.equal(await page.locator(".taco-bubble", { hasText: /Fed and happy/ }).count(), 0, "the same meal is not announced twice");
    await page.context().close();
  });
}

test("petting the taco says what it needs, or explains circle heat", async () => {
  const cold = await circle(0);
  const hungry = await open(cold.ana, cold.circleId, SIZES[1]);
  await pet(hungry);
  await expect(hungry.locator(".now-row .taco-bubble")).toHaveText(HUNGRY);
  await shot(hungry, "pet-need-line.png");
  await hungry.context().close();

  const hot = await circle(9);
  const full = await open(hot.ana, hot.circleId, SIZES[1]);
  await pet(full);
  const bubble = full.locator(".now-row .taco-bubble");
  await bubble.waitFor();
  assert.match((await bubble.textContent())!, TEACH);
  assert.ok(!(await bubble.textContent())!.includes("Cy"), "no names");
  await shot(full, "pet-explainer-line.png");
  await full.context().close();
});

test("You explains how the circle taco works, and the sheet lists the circle's stages", async () => {
  const warm = await circle(2);
  const page = await open(warm.cy, warm.circleId, SIZES[1]);
  await openYou(page);
  const section = page.locator(".taco-card .taco-circle");
  await expect(section.getByRole("heading", { name: "How the circle taco works" })).toBeVisible();
  const text = (await section.textContent())!;
  assert.match(text, /Meetups that happened feed it most \(10\), then new plans \(3\), poll answers \(1\) and a little chat/);
  assert.match(text, /Tortilla, Mild, Medium, Spicy, Hot, Fuego, Volcán/);
  assert.match(text, /cools gently when it's quiet.*everyone counts the same/);
  assert.equal(await section.locator("p").count(), 4, "short: intro, feeds, names, cools");
  assert.ok(!text.includes("\u2014"));
  await section.scrollIntoViewIfNeeded();
  await shot(page, "you-how-the-circle-taco-works.png");
  await page.locator(".taco-card .taco-level-btn").click();
  const stages = page.locator(".taco-sheet .taco-level-row");
  await expect(stages).toHaveCount(7);
  await expect(page.locator(".taco-sheet .taco-level-row.current .taco-badge")).toHaveText("Your circle is here");
  await expect(page.locator(".taco-sheet .taco-level-row.current")).toHaveCount(1);
  await expect(page.locator(".taco-sheet .taco-mine, .taco-sheet .taco-points")).toHaveCount(0);
  await shot(page, "you-stages-sheet.png");
  await page.context().close();
});

test("other people's faces are plain in the members list (no level ring, no Lv badge), and chat shows no sender faces at all", async () => {
  const busy = await circle(3);
  await hangry.call("POST", "/api/circles/chat", busy.cy.token, { text: "Taco night was great" });
  const page = await open(busy.ana, busy.circleId, SIZES[1]);
  await page.locator(".tabbar").getByRole("button", { name: "Circle", exact: true }).click();
  const row = page.locator(".member-row", { hasText: "Cy" });
  await expect(row.locator(".avatar-wrap .avatar")).toHaveCount(1);
  await expect(page.locator(".member-row .taco-badge, .member-row svg.taco-frame, .member-row [data-level]")).toHaveCount(0);
  assert.ok(!/Lv\s?\d/.test((await page.locator(".member-row").allTextContents()).join(" ")), "no Lv text on any member");
  await shot(page, "members-plain-faces.png");

  await page.locator(".tabbar").getByRole("button", { name: /^Chat/ }).click();
  await page.locator("#chat-log .chat-msg", { hasText: "Taco night was great" }).waitFor();
  await expect(page.locator("#chat-log .chat-msg-avatar, #chat-log .avatar")).toHaveCount(0);
  await expect(page.locator("#chat-log svg.taco-frame, #chat-log [data-level], #chat-log .avatar-ring")).toHaveCount(0);
  await shot(page, "chat-plain-faces.png");
  await page.context().close();
});
