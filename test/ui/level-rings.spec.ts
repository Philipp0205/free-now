import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import type { BrowserContextOptions, Page } from "playwright-core";
import { SIZES, UA, openYouSection, testEmail, useHangry } from "./harness.js";
import { skipWhatsNew } from "./whats-new-seen.js";

// Fake people only. Screenshots go to test/ui/screenshots (gitignored).
const SHOT_DIR = path.resolve("test/ui/screenshots/level-rings");
const hangry = useHangry({ tz: "UTC" });

const POINTS = [0, 3, 8, 15, 30, 60, 120];

type Person = { token: string; id: string; name: string };

/** A fake person with taco points written straight into the durable table. */
async function person(name: string, points: number, code?: string): Promise<Person & { circleId: string; inviteCode: string }> {
  const made = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name, code });
  const circle = code ? (await hangry.call("GET", "/api/me", made.token)).circle : (await hangry.call("POST", "/api/circles", made.token, { name: "Friends" })).circle;
  const id = (await hangry.call("GET", "/api/me", made.token)).user.id as string;
  const insert = hangry.db.prepare("INSERT INTO taco_points (user_id, kind, event_id, role, earned_at) VALUES (?, 'plan', ?, 'join', ?)");
  for (let i = 0; i < points; i += 1) insert.run(id, `seed-${id}-${i}`, Date.now());
  return { token: made.token, id, name, circleId: circle.id, inviteCode: circle.inviteCode };
}

/** Seven people, one per level 0..6, all in one circle. */
async function crew(): Promise<{ people: Array<Person & { circleId: string }>; circleId: string }> {
  const first = await person("Lv0", POINTS[0]);
  const people = [first];
  for (let level = 1; level < POINTS.length; level += 1) people.push(await person(`Lv${level}`, POINTS[level], first.inviteCode));
  return { people, circleId: first.circleId };
}

async function open(who: { token: string; circleId: string }, options: BrowserContextOptions = {}, width = 360, height = 640): Promise<Page> {
  hangry.confirmEmails();
  const context = await hangry.browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, userAgent: UA, ...options });
  await skipWhatsNew(context);
  await context.route(/arcgisonline|tile\.openstreetmap|basemaps\.cartocdn|protomaps|\.pmtiles/, (route) => route.fulfill({ status: 204, body: "" }));
  await context.addInitScript(([value, circle]) => {
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_circle", circle);
    localStorage.setItem("fn_installed", "1");
    localStorage.setItem("fn_install_later", String(Date.now()));
  }, [who.token, who.circleId]);
  const page = await context.newPage();
  await page.goto(hangry.baseUrl);
  await page.locator(".tabbar").waitFor();
  return page;
}

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  for (const scheme of ["dark", "light"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(SHOT_DIR, `${name}-${scheme}.png`), animations: "disabled" });
  }
}

const rings = (page: Page, scope: string) => page.locator(`${scope} .avatar-ring`);

test("the members list, an event card and the profile draw the ring for each level", { timeout: 120_000 }, async () => {
  const { people, circleId } = await crew();
  const [viewer] = people;
  // A Free now post has already happened, so it earns points at once: the top level hosts it, since host points would lift a lower level.
  const host = people[people.length - 1];
  const social = await hangry.call("POST", "/api/socials", host.token, { note: "Tacos" });
  for (const other of people.slice(0, -1)) await hangry.call("POST", `/api/socials/${social.social.id}/reply`, other.token, { reply: "in" });

  for (const [width, height] of SIZES) {
    const page = await open(viewer, {}, width, height);
    try {
      const faces = await rings(page, ".card-now").evaluateAll((nodes) => nodes.map((node) => ({
        frame: node.getAttribute("data-frame"),
        level: node.getAttribute("data-level"),
        id: node.querySelector(".avatar")?.getAttribute("data-person"),
        size: Math.round(node.getBoundingClientRect().width),
      })));
      assert.ok(faces.length >= 2, `event card shows faces at ${width}`);
      for (const face of faces) {
        const index = people.findIndex((p) => p.id === face.id);
        assert.ok(index >= 0);
        assert.equal(face.level, String(index));
        assert.equal(face.frame, "small");
        assert.equal(face.size, 28, "a ring does not change the requested size");
      }
      if (width === 360) await shot(page, "event-card");

      await page.getByRole("button", { name: "Circle", exact: true }).click();
      for (let level = 0; level < POINTS.length; level += 1) {
        const ring = page.locator(".member-row").filter({ hasText: `Lv${level}` }).locator(".avatar-ring").first();
        await expect(ring).toHaveAttribute("data-frame", "small");
        await expect(ring.locator("svg.taco-frame")).toHaveAttribute("data-level", String(level));
        await expect(ring.locator(".taco-frame-sheen")).toHaveCount(level >= 4 ? 1 : 0);
        await expect(ring.locator(".taco-frame-orbit")).toHaveCount(level === 6 ? 1 : 0);
        await expect(ring).toHaveAttribute("data-level", String(level));
        const box = (await ring.boundingBox())!;
        assert.equal(Math.round(box.width), 40);
        assert.equal(Math.round(box.height), 40);
        const face = (await ring.locator(".avatar").boundingBox())!;
        assert.equal(Math.round(face.width), 40, "the ring is drawn on the face, which keeps its size");
      }
      await page.locator(".member-row").filter({ hasText: "Lv6" }).scrollIntoViewIfNeeded();
      await shot(page, `members-${width}`);
    } finally {
      await page.context().close();
    }
  }

  for (const level of [0, 3, 4, 5, 6]) {
    const page = await open(people[level]);
    try {
      await openYouSection(page, "Profile");
      const ring = page.locator(".avatar-ring:has(> .avatar.lg)");
      await expect(ring).toHaveAttribute("data-frame", "large");
      await expect(ring).toHaveAttribute("data-level", String(level));
      assert.equal(Math.round((await ring.locator(".avatar").boundingBox())!.width), 72, "the face keeps its size");
      const box = (await ring.boundingBox())!;
      assert.equal(Math.round(box.width), 72);
      assert.equal(Math.round(box.height), 72);
      await shot(page, `profile-level-${level}`);
    } finally {
      await page.context().close();
    }
  }
  assert.ok(circleId);
});

// Animated parts per level on the large profile face: selector -> running animation name.
const MOTION: Record<number, Record<string, string>> = {
  4: { ".taco-frame-pulse": "taco-pulse", ".taco-frame-sheen": "taco-sweep" },
  5: { ".taco-frame-flame": "taco-spin", ".taco-frame-flicker": "taco-flicker", ".taco-frame-sheen": "taco-sweep" },
  6: { ".taco-frame-pulse": "taco-pulse", ".taco-frame-spark": "taco-twinkle", ".taco-frame-orbit": "taco-spin" },
};

test("the animated rings run their animation, and stand still under reduced motion", { timeout: 120_000 }, async () => {
  const { people } = await crew();
  const animation = async (level: number, reducedMotion: "reduce" | "no-preference") => {
    const page = await open(people[level], { reducedMotion });
    try {
      await openYouSection(page, "Profile");
      const ring = page.locator(".avatar-ring:has(> .avatar.lg)");
      await ring.waitFor();
      return await ring.evaluate((node, selectors) => Object.fromEntries(selectors.map((selector) =>
        [selector, getComputedStyle(node.querySelector(selector)!).animationName])), Object.keys(MOTION[level]));
    } finally {
      await page.context().close();
    }
  };
  for (const level of [4, 5, 6]) {
    assert.deepEqual(await animation(level, "no-preference"), MOTION[level], `level ${level} animates`);
    const still = Object.fromEntries(Object.keys(MOTION[level]).map((selector) => [selector, "none"]));
    assert.deepEqual(await animation(level, "reduce"), still, `level ${level} is still with reduced motion`);
  }
});

test("every level from 1 to 6 draws a different ring colour set", { timeout: 120_000 }, async () => {
  const { people } = await crew();
  const page = await open(people[0]);
  try {
    await page.getByRole("button", { name: "Circle", exact: true }).click();
    const looks = new Set<string>();
    for (let level = 1; level < POINTS.length; level += 1) {
      const ring = page.locator(".member-row").filter({ hasText: `Lv${level}` }).locator(".avatar-ring").first();
      await ring.waitFor();
      looks.add(await ring.evaluate((node) => [...new Set([...node.querySelectorAll("svg.taco-frame circle, svg.taco-frame path")]
        .map((mark) => getComputedStyle(mark).stroke + getComputedStyle(mark).fill))].join("|")));
    }
    assert.equal(looks.size, 6, "no two levels share their ring colours");
  } finally {
    await page.context().close();
  }
});

test("chat shows a face on the first message of a run only, keeps one text edge, and still swipes to reply", { timeout: 120_000 }, async () => {
  const { people } = await crew();
  const [alex, , , , , , lv6] = people;
  const lv3 = people[3];
  await hangry.call("POST", "/api/circles/chat", lv6.token, { text: "b one" });
  await hangry.call("POST", "/api/circles/chat", lv6.token, { text: "b two" });
  await hangry.call("POST", "/api/circles/chat", alex.token, { text: "own line" });
  await hangry.call("POST", "/api/circles/chat", lv3.token, { text: "c one" });
  await hangry.call("POST", "/api/circles/chat", lv6.token, { text: "b three" });

  const page = await open(alex);
  try {
    await page.locator(".tabbar").getByRole("button", { name: /^Chat/ }).click();
    await page.locator(".chat-msg", { hasText: "b three" }).waitFor();
    const rows = await page.locator(".chat-msg").evaluateAll((nodes) => nodes.map((row) => {
      const face = row.querySelector(".chat-msg-avatar .avatar-ring");
      return {
        text: row.querySelector("p")?.textContent,
        level: face?.getAttribute("data-level") ?? null,
        size: face ? Math.round(face.getBoundingClientRect().width) : 0,
        initial: face?.querySelector(".avatar")?.textContent ?? null,
        photo: Boolean(face?.querySelector("img")),
        edge: Math.round(row.querySelector("p")!.getBoundingClientRect().left),
      };
    }));
    const by = (text: string) => rows.find((row) => row.text === text)!;
    assert.equal(by("b one").level, "6");
    assert.equal(by("b one").size, 32);
    assert.equal(by("b one").initial, "L", "no photo falls back to initials");
    assert.equal(by("b one").photo, false);
    assert.equal(by("b two").level, null, "same sender, no second face");
    assert.equal(by("own line").level, null, "no face on your own message");
    assert.equal(by("c one").level, "3");
    assert.equal(by("b three").level, "6", "a new run after someone else spoke");
    assert.equal(new Set(rows.map((row) => row.edge)).size, 1, "every row starts text on the same edge");
    await shot(page, "chat");

    // A swipe that starts on the face still starts a reply.
    const box = (await page.locator(".chat-msg", { hasText: "b one" }).boundingBox())!;
    const x = Math.round(box.x + 20);
    const y = Math.round(box.y + 12);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    for (let dx = 10; dx <= 110; dx += 10) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + dx, y: y + 1 }] });
      await page.waitForTimeout(16);
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await cdp.detach();
    await page.locator(".reply-preview", { hasText: "b one" }).waitFor();
  } finally {
    await page.context().close();
  }
});
