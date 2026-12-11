import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { UA, openYou, useHangry } from "./harness.js";
import { skipWhatsNew } from "./whats-new-seen.js";
import { testEmail } from "../http.js";

const ADMIN = "a".repeat(32);
const hangry = useHangry({ env: { ADMIN_TOKEN: ADMIN } });
const SHOTS = new URL("./screenshots/mascot-flair/", import.meta.url);
const NAME = "Let friends know you're free now";
const GEAR_IDS = ["lime", "bandana", "maracas", "sauce", "poncho", "chain", "glints", "podium"];
const GEAR_LEVEL: Record<string, number> = { lime: 1, bandana: 2, maracas: 3, sauce: 4, poncho: 5, chain: 6, glints: 6, podium: 6 };
const HEAT = ["Tortilla", "Mild", "Medium", "Spicy", "Hot", "Fuego", "Volcán"];
// Every mood hook must exist exactly once inside .t-body at every level.
const HOOKS = [".t-face", ".t-eyes-open", ".t-eyes-closed", ".t-eyes-dots", ".t-eyes-big", ".t-cheeks", ".t-brows", ".t-tear", ".t-arm", ".t-back", ".t-front"];
const MOOD_QUIET = "Quiet day, I'm hungry for plans";
const LINE = new RegExp(`^(${MOOD_QUIET}|It's late, I'm sleepy .*|\\d+ friends? (is|are) free now|\\d+ plans? coming up|Nothing planned yet .*|\\d+ more points? to .+)$`);
const DAY2 = "2026-12-10T14:00:00";

type Who = { token: string; circleId: string; userId: string };
type Opts = { level?: number; seed?: Record<string, string>; date?: string; reduced?: boolean; keepBubble?: boolean; random?: number };

/** Fake user over the API, in a fresh circle. */
async function fakeUser(birthday = false): Promise<Who> {
  const me = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Taco" });
  const { circle } = await hangry.call("POST", "/api/circles", me.token, { name: "Taco circle" });
  if (birthday) await hangry.call("POST", `/api/admin/users/${me.user.id}/buzz-animation`, ADMIN, { buzzAnimation: "birthday" });
  return { token: me.token, circleId: circle.id, userId: me.user.id };
}

/** Opens Now with seeded localStorage, an optional faked taco level and an optional faked local date. */
async function open(who: Who, opts: Opts = {}): Promise<Page> {
  const context = await hangry.browser.newContext({
    viewport: { width: 360, height: 740 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    userAgent: UA,
    reducedMotion: opts.reduced ? "reduce" : "no-preference",
  });
  await skipWhatsNew(context);
  if (opts.random !== undefined) await context.addInitScript((value) => { Math.random = () => value; }, opts.random);
  if (opts.date) {
    await context.addInitScript((iso) => {
      const Real = Date;
      const offset = new Real(iso).getTime() - Real.now();
      class Fake extends Real {
        constructor(...args: any[]) {
          if (args.length === 0) super(Real.now() + offset);
          else super(...(args as [number]));
        }
        static now() {
          return Real.now() + offset;
        }
      }
      (window as any).Date = Fake;
    }, opts.date);
  }
  if (opts.level !== undefined) {
    await context.route("**/api/me", async (route) => {
      if (route.request().method() !== "GET") return route.continue();
      const json = await (await route.fetch()).json();
      json.taco = { ...json.taco, level: opts.level };
      await route.fulfill({ json });
    });
  }
  const page = await context.newPage();
  await page.goto(`${hangry.baseUrl}/robots.txt`);
  await page.evaluate(([token, circle, seed, keep]) => {
    localStorage.clear();
    localStorage.setItem("fn_token", token as string);
    localStorage.setItem("fn_circle", circle as string);
    localStorage.setItem("fn_install_later", String(Date.now()));
    if (!keep) localStorage.setItem("fn_taco_bubble", JSON.stringify({ day: "1999-01-01", count: 0 }));
    for (const [k, v] of Object.entries(seed as Record<string, string>)) localStorage.setItem(k, v);
  }, [who.token, who.circleId, opts.seed ?? {}, !!opts.keepBubble] as const);
  await page.goto(hangry.baseUrl);
  await page.getByRole("button", { name: NAME }).waitFor();
  return page;
}

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.locator(".now-row").screenshot({ path: new URL(`${name}.png`, SHOTS).pathname });
}

const orb = (page: Page) => page.locator(".orb.taco-shell");
const attr = (page: Page, name: string) => orb(page).getAttribute(name);
const bodyBox = (page: Page, sel = "") => page.locator(`.orb.taco-shell .t-body ${sel}`.trim()).first().boundingBox();

type Rect = { x: number; y: number; width: number; height: number };
const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** Client rects of every shape in each gear group by id (a group box would span its far apart pieces), and of the outfit and face spots. */
async function rects(page: Page) {
  return page.evaluate(() => {
    const rect = (n: Element) => {
      const r = n.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    };
    const gear: Record<string, Rect[]> = {};
    // The face group box also holds hidden eye and mouth variants, so the face is checked part by part, only the parts that are drawn.
    const faceParts = (face: Element): Rect[] => {
      const shown = (n: Element) => { for (let e: Element | null = n; e && e !== face.parentElement; e = e.parentElement) if (Number(getComputedStyle(e).opacity) === 0) return false; return true; };
      return [...face.querySelectorAll("path, ellipse, circle")].filter(shown).map(rect).filter((r) => r.width > 0 && r.height > 0);
    };
    document.querySelectorAll(".orb.taco-shell .t-gear").forEach((n) => {
      gear[n.getAttribute("class")!.replace("t-gear t-gear-", "")] = [...n.querySelectorAll("path, rect, ellipse, circle, text")].map(rect);
    });
    const spots: Record<string, Rect[]> = {};
    for (const sel of [".t-outfit-santa", ".t-outfit-party", ".t-outfit-shades", ".t-face"]) {
      const n = document.querySelector(`.orb.taco-shell ${sel}`);
      if (n) spots[sel.slice(1)] = sel === ".t-face" ? faceParts(n) : [rect(n)];
    }
    return { gear, spots };
  });
}

test("every level wears exactly its own gear and the lower pieces, with every mood hook once", { timeout: 120_000 }, async () => {
  const who = await fakeUser();
  for (let level = 0; level <= 6; level++) {
    const page = await open(who, { level });
    try {
      assert.equal(await attr(page, "data-taco-level"), String(level));
      assert.equal(await attr(page, "data-taco-form"), null);
      assert.equal(await page.locator("[class*='t-form-'], .t-evolving, .t-aura, .t-deco").count(), 0, "no creature forms");
      for (const hook of HOOKS) assert.equal(await page.locator(`.orb.taco-shell .t-body ${hook}`).count(), 1, `level ${level} ${hook}`);
      assert.equal(await page.locator(".orb.taco-shell .t-z").count(), 3);
      assert.equal(await page.locator(".orb.taco-shell .t-sparkle").count(), 3);
      for (const id of GEAR_IDS) {
        const want = GEAR_LEVEL[id] <= level ? 1 : 0;
        assert.equal(await page.locator(`.orb.taco-shell .t-gear.t-gear-${id}`).count(), want, `level ${level} ${id}`);
      }
      assert.equal(await page.locator(".orb.taco-shell .t-gear").count(), GEAR_IDS.filter((id) => GEAR_LEVEL[id] <= level).length);
      assert.equal(await page.locator(".orb.taco-shell .t-fx > .t-gear-sauce, .orb.taco-shell .t-fx > .t-gear-podium").count(), level >= 6 ? 2 : level >= 4 ? 1 : 0);
      assert.equal(await page.locator(".orb.taco-shell .t-body .t-gear-sauce, .orb.taco-shell .t-body .t-gear-podium").count(), 0, "sauce and podium stay outside the body");
      assert.equal(await page.locator(".orb.taco-shell .t-body .t-gear-poncho, .orb.taco-shell .t-body .t-gear-lime").count(), level >= 5 ? 2 : level >= 1 ? 1 : 0);
      assert.equal(await page.getByRole("button", { name: NAME }).count(), 1);
      await shot(page, `level-${level}`);
    } finally {
      await page.context().close();
    }
  }
});

test("no gear covers the hat spot or the face, with every outfit on at level 6", { timeout: 90_000 }, async () => {
  const cases: [string, string, boolean][] = [["santa", "2026-12-10T12:00:00", false], ["party-shades", "2026-07-10T12:00:00", true]];
  for (const [label, date, birthday] of cases) {
    const page = await open(await fakeUser(birthday), { level: 6, date, reduced: true });
    try {
      await page.locator(".orb.taco-shell .t-gear-podium").waitFor({ state: "attached" });
      const { gear, spots } = await rects(page);
      assert.ok(spots["t-face"]?.length, "face");
      assert.deepEqual(Object.keys(gear).sort(), [...GEAR_IDS].sort());
      assert.ok(Object.keys(spots).length >= 2, `${label} has an outfit`);
      for (const [spot, spotRects] of Object.entries(spots)) {
        for (const [id, parts] of Object.entries(gear)) assert.ok(!parts.some((part) => spotRects.some((spotRect) => overlaps(part, spotRect))), `${label}: ${id} overlaps ${spot}`);
      }
      await shot(page, `level-6-${label}`);
    } finally {
      await page.context().close();
    }
  }
});

test("the gear stays beside the taco inside the Now row and the layout does not move", { timeout: 90_000 }, async () => {
  const who = await fakeUser();
  const plain = await open(who, { level: 0, date: DAY2, reduced: true });
  await plain.locator(".now-row .hint").waitFor();
  const hintPlain = await plain.locator(".now-row .hint").boundingBox();
  const rowPlain = await plain.locator(".now-row").boundingBox();
  await plain.context().close();
  const page = await open(who, { level: 6, date: DAY2, reduced: true });
  try {
    await page.locator(".now-row .hint").waitFor();
    const row = (await page.locator(".now-row").boundingBox())!;
    const art = (await page.locator(".orb.taco-shell .t-art").boundingBox())!;
    const { gear } = await rects(page);
    for (const [id, parts] of Object.entries(gear)) {
      for (const box of parts) assert.ok(box.x >= art.x - 12 && box.x + box.width <= art.x + art.width + 12, `${id} stays beside the taco ${JSON.stringify([box, art])}`);
    }
    assert.deepEqual(await page.locator(".now-row .hint").boundingBox(), hintPlain);
    assert.deepEqual(row, rowPlain);
  } finally {
    await page.context().close();
  }
});

test("the maracas shake slowly with motion on from level 3, and hold still under reduced motion", { timeout: 60_000 }, async () => {
  const who = await fakeUser();
  const moving = await open(who, { level: 3 });
  try {
    await moving.waitForFunction(() => {
      const nodes = [...document.querySelectorAll(".orb.taco-shell .t-maracas")];
      return nodes.length === 2 && nodes.every((n) => n.getAnimations().some((a) => (a as CSSAnimation).animationName === "gear-shake"));
    });
  } finally {
    await moving.context().close();
  }
  const still = await open(who, { level: 6, reduced: true });
  try {
    const name = (sel: string) => still.locator(`.orb.taco-shell ${sel}`).first().evaluate((n) => getComputedStyle(n).animationName);
    // Chrome reports "none" or an empty name for an element with no animation.
    assert.ok(["none", ""].includes(await name(".t-maracas")), `maracas animation ${await name(".t-maracas")}`);
    assert.ok(["none", ""].includes(await name(".t-glint")), `glint animation ${await name(".t-glint")}`);
    assert.equal(await still.locator(".orb.taco-shell .t-glint").count(), 3);
    assert.equal(await still.locator(".orb.taco-shell .t-art *").evaluateAll((nodes) => nodes.filter((n) => n.getAnimations().length > 0).length), 0);
  } finally {
    await still.context().close();
  }
});

test("the level 6 glints twinkle with motion on", { timeout: 60_000 }, async () => {
  const page = await open(await fakeUser(), { level: 6 });
  try {
    await page.waitForFunction(() => document.querySelector(".orb.taco-shell .t-glint")?.getAnimations().some((a) => (a as CSSAnimation).animationName === "gear-twinkle"));
  } finally {
    await page.context().close();
  }
});

test("the You screen names the next level with its heat name", { timeout: 60_000 }, async () => {
  const page = await open(await fakeUser(), { level: 2 });
  try {
    await openYou(page);
    const next = page.locator(".taco-card .taco-next");
    await next.waitFor();
    assert.match((await next.textContent())!, new RegExp(`^\\d+ more points? to ${HEAT[1]}$`));
    assert.equal(await page.locator(".taco-card .taco-level").textContent(), HEAT[0]);
  } finally {
    await page.context().close();
  }
});

const OUTFIT_CASES: [string, string, boolean, string][] = [
  ["December", "2026-12-10T12:00:00", false, "santa"],
  ["December birthday", "2026-12-10T12:00:00", true, "party"],
  ["July", "2026-07-10T12:00:00", false, "shades"],
  ["July birthday", "2026-07-10T12:00:00", true, "party shades"],
  ["March", "2026-03-10T12:00:00", false, ""],
];

for (const [label, date, birthday, expected] of OUTFIT_CASES) {
  test(`outfits: ${label} gives "${expected}" on the one taco`, { timeout: 60_000 }, async () => {
    const page = await open(await fakeUser(birthday), { level: 5, date });
    try {
      assert.equal(await attr(page, "data-taco-outfit"), expected);
      for (const name of ["santa", "party", "shades"]) {
        const count = await page.locator(`.orb.taco-shell .t-body > .t-outfit .t-outfit-${name}`).count();
        assert.equal(count, expected.split(" ").includes(name) ? 1 : 0, name);
      }
      assert.equal(await page.locator(".orb.taco-shell .t-outfit").count(), 1);
      await shot(page, `outfit-${label.toLowerCase().replace(" ", "-")}`);
    } finally {
      await page.context().close();
    }
  });
}

test("the speech bubble shows the mood line, keeps the layout, is dismissed by a tap and counts for the day", { timeout: 60_000 }, async () => {
  const page = await open(await fakeUser(), { keepBubble: true, date: DAY2, random: 0 });
  try {
    const hint = page.locator(".now-row .hint");
    const before = await hint.boundingBox();
    const orbBefore = await orb(page).boundingBox();
    const bubble = page.locator(".now-row .taco-bubble");
    await bubble.waitFor({ timeout: 5000 });
    assert.equal(await bubble.getAttribute("role"), "status");
    assert.equal(await bubble.getAttribute("aria-live"), "polite");
    assert.equal(await bubble.textContent(), MOOD_QUIET);
    assert.deepEqual(await hint.boundingBox(), before);
    assert.deepEqual(await orb(page).boundingBox(), orbBefore);
    assert.equal(await page.getByRole("button", { name: NAME }).count(), 1);
    assert.equal(await page.locator(".taco-bubble").evaluate((n) => getComputedStyle(n).animationName), "taco-bubble-pop");
    await shot(page, "bubble");
    const saved = JSON.parse((await page.evaluate(() => localStorage.getItem("fn_taco_bubble")))!);
    assert.equal(saved.count, 1);
    await bubble.click();
    await bubble.waitFor({ state: "detached" });
  } finally {
    await page.context().close();
  }
});

test("a high pick shows a data line instead of the mood line", { timeout: 60_000 }, async () => {
  const page = await open(await fakeUser(), { keepBubble: true, date: DAY2, random: 0.99 });
  try {
    await page.locator(".now-row .taco-bubble").waitFor({ timeout: 5000 });
    const text = (await page.locator(".now-row .taco-bubble").textContent())!;
    assert.notEqual(text, MOOD_QUIET);
    assert.match(text, /^(Nothing planned yet .*|\d+ more points? to .+)$/);
  } finally {
    await page.context().close();
  }
});

test("the speech bubble hides by itself after about six seconds", { timeout: 60_000 }, async () => {
  const page = await open(await fakeUser(), { keepBubble: true });
  try {
    const bubble = page.locator(".now-row .taco-bubble");
    await bubble.waitFor({ timeout: 5000 });
    const shownAt = Date.now();
    await bubble.waitFor({ state: "detached", timeout: 9000 });
    const lasted = Date.now() - shownAt;
    assert.ok(lasted >= 4500 && lasted <= 8000, `lasted ${lasted}ms`);
  } finally {
    await page.context().close();
  }
});

test("a pet shows the mood line even past the daily cap, at most once every 20 seconds, clear of the geared taco", { timeout: 90_000 }, async () => {
  const capped = { fn_taco_bubble: JSON.stringify({ day: "2026-12-10", count: 3 }) };
  const page = await open(await fakeUser(), { level: 6, date: DAY2, keepBubble: true, seed: capped });
  try {
    await page.waitForTimeout(2500);
    assert.equal(await page.locator(".taco-bubble").count(), 0, "the cap blocks the automatic bubble");
    const box = (await orb(page).boundingBox())!;
    const press = async () => {
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(700);
      await page.mouse.up();
    };
    const bubble = page.locator(".now-row .taco-bubble");
    const firstAt = Date.now();
    await press();
    await bubble.waitFor({ timeout: 3000 });
    assert.equal(await bubble.textContent(), MOOD_QUIET);
    const talk = (await bubble.boundingBox())!;
    const body = (await bodyBox(page))!;
    assert.ok(talk.x >= body.x + body.width, "the bubble does not overlap the taco and its gear");
    await shot(page, "bubble-after-pet");
    await bubble.click();
    await bubble.waitFor({ state: "detached" });
    await page.waitForTimeout(1600);
    await press();
    await page.waitForTimeout(800);
    assert.equal(await bubble.count(), 0, "a second pet inside 20 seconds stays quiet");
    await page.waitForTimeout(Math.max(0, 21_000 - (Date.now() - firstAt)));
    await press();
    await bubble.waitFor({ timeout: 3000 });
    assert.equal(await bubble.textContent(), MOOD_QUIET);
  } finally {
    await page.context().close();
  }
});

test("the speech bubble stops at three a day, tolerates bad saved data and has no pop under reduced motion", { timeout: 60_000 }, async () => {
  const who = await fakeUser();
  const day = new Date();
  const local = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
  const capped = await open(who, { keepBubble: true, seed: { fn_taco_bubble: JSON.stringify({ day: local, count: 3 }) } });
  await capped.waitForTimeout(3000);
  assert.equal(await capped.locator(".taco-bubble").count(), 0);
  await capped.context().close();

  const bad = await open(who, { keepBubble: true, reduced: true, seed: { fn_taco_bubble: "{not json" } });
  try {
    const bubble = bad.locator(".now-row .taco-bubble");
    await bubble.waitFor({ timeout: 5000 });
    assert.match((await bubble.textContent())!, LINE);
    assert.equal(await bubble.evaluate((n) => getComputedStyle(n).animationName), "none");
    await shot(bad, "bubble-reduced-motion");
  } finally {
    await bad.context().close();
  }
});
