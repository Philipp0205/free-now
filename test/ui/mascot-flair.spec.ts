import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { UA, openYou, useHangry } from "./harness.js";
import { skipWhatsNew } from "./whats-new-seen.js";
import { testEmail } from "../http.js";
import { seedChat } from "./heat-seed.js";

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
const HUNGRY = "I'm getting hungry, a meetup would fill me up";
const EXPLAINER = /^(Meetups that happen.*|Plans keep me warm.*|Everyone counts the same.*|I cool off.*|Poll answers are.*)$/;
const LINE = new RegExp(`^(${MOOD_QUIET}|It's late, I'm sleepy .*|\\d+ friends? (is|are) free now|\\d+ plans? coming up|Nothing planned yet .*|Cosy and quiet here.*|It's been quiet lately, getting a bit cold here|I'm getting hungry.*|Meetups that happen.*|Plans keep me warm.*|Everyone counts the same.*|I cool off.*|Poll answers are.*|(One|A couple) more meetups? .*)$`);
const DAY2 = "2026-12-10T14:00:00";

type Who = { token: string; circleId: string; userId: string };
type Opts = { level?: number; seed?: Record<string, string>; date?: string; reduced?: boolean; clock?: boolean; width?: number };

/** Fake user over the API, in a fresh circle. `warm` adds a few chat lines so the circle is at heat 1 instead of napping at 0. */
async function fakeUser(birthday = false, warm = false): Promise<Who> {
  const me = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Taco" });
  const { circle } = await hangry.call("POST", "/api/circles", me.token, { name: "Taco circle" });
  if (warm) seedChat(hangry.db, circle.id, me.user.id, 30);
  if (birthday) await hangry.call("POST", `/api/admin/users/${me.user.id}/buzz-animation`, ADMIN, { buzzAnimation: "birthday" });
  return { token: me.token, circleId: circle.id, userId: me.user.id };
}

/** Opens Now with seeded localStorage, an optional faked circle heat level and an optional faked local date. */
async function open(who: Who, opts: Opts = {}): Promise<Page> {
  const context = await hangry.browser.newContext({
    viewport: { width: opts.width ?? 360, height: opts.width && opts.width < 360 ? 568 : 740 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    userAgent: UA,
    reducedMotion: opts.reduced ? "reduce" : "no-preference",
  });
  await skipWhatsNew(context);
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
      json.circle.heat = { ...json.circle.heat, level: opts.level };
      await route.fulfill({ json });
    });
  }
  const page = await context.newPage();
  if (opts.clock) await page.clock.install({ time: new Date(opts.date ?? DAY2) });
  await page.goto(`${hangry.baseUrl}/robots.txt`);
  await page.evaluate(([token, circle, seed]) => {
    localStorage.clear();
    localStorage.setItem("fn_token", token as string);
    localStorage.setItem("fn_circle", circle as string);
    localStorage.setItem("fn_install_later", String(Date.now()));
    for (const [k, v] of Object.entries(seed as Record<string, string>)) localStorage.setItem(k, v);
  }, [who.token, who.circleId, opts.seed ?? {}] as const);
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
      assert.equal(await attr(page, "data-heat"), String(level));
      assert.equal(await attr(page, "data-taco-level"), null, "the button follows the circle, not a person");
      assert.equal(await attr(page, "data-taco-form"), null);
      assert.equal(await page.locator("[class*='t-form-'], .t-evolving, .t-aura, .t-deco").count(), 0, "no creature forms");
      assert.equal(await page.locator(".orb.taco-shell .t-heat-flame").count() > 0, level >= 5, `level ${level} flames`);
      assert.equal(await page.locator(".orb.taco-shell .t-heat-spark").count() > 0, level >= 5, `level ${level} sparkles`);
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

test("the You screen keeps your own level private and names your next level with its heat name", { timeout: 60_000 }, async () => {
  const page = await open(await fakeUser());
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

const bubbleText = (page: Page) => page.locator(".now-row .taco-bubble").textContent();
/** A tap on the bubble, sent straight to it so Playwright never scrolls the page to reach it. */
const tapBubble = (page: Page) => page.locator(".now-row .taco-bubble").dispatchEvent("click");
/** boundingBox, retried while a re-render swaps the element out (it returns null for a detached node). */
async function boxOf(locator: ReturnType<Page["locator"]>): Promise<Rect> {
  for (let i = 0; i < 20; i++) {
    const box = await locator.boundingBox().catch(() => null);
    if (box) return box;
    await locator.page().waitForTimeout(100);
  }
  throw new Error("no bounding box");
}
/** Where an element sits inside the Now row, so a page scroll does not count as a layout move. */
async function inRow(page: Page, selector: string) {
  const row = await boxOf(page.locator(".now-row"));
  const box = await boxOf(page.locator(selector).first());
  return { x: box.x - row.x, y: box.y - row.y, width: box.width, height: box.height };
}

test("the speech bubble is always on, starts with the mood line, then explains circle heat while the circle is cold, rotates on the clock, and a tap skips ahead", { timeout: 60_000 }, async () => {
  const page = await open(await fakeUser(false, true), { clock: true });
  try {
    const bubble = page.locator(".now-row .taco-bubble");
    await bubble.waitFor({ timeout: 5000 });
    const hint = await inRow(page, ".now-row .hint");
    const orbBox = await inRow(page, ".orb.taco-shell");
    assert.equal(await bubble.getAttribute("role"), "status");
    assert.equal(await bubble.getAttribute("aria-live"), "off", "the automatic rotation is silent");
    assert.equal(await bubble.textContent(), MOOD_QUIET);
    const style = await bubble.evaluate((n) => ({ size: getComputedStyle(n).fontSize, weight: getComputedStyle(n).fontWeight, position: getComputedStyle(n).position }));
    assert.deepEqual(style, { size: "15px", weight: "600", position: "absolute" });
    await shot(page, "bubble");
    const seen = [MOOD_QUIET];
    for (let i = 0; i < 3; i++) {
      await page.clock.runFor(7100);
      const text = (await bubbleText(page))!;
      assert.notEqual(text, seen[seen.length - 1], "no immediate repeat");
      assert.match(text, LINE);
      assert.equal(await bubble.getAttribute("aria-live"), "off");
      seen.push(text);
    }
    assert.match(seen[1], EXPLAINER, "a cold circle explains itself right after the mood line");
    assert.match(seen[2], EXPLAINER);
    await tapBubble(page);
    assert.notEqual(await bubble.textContent(), seen[3], "a tap skips to the next line");
    assert.match((await bubble.textContent())!, LINE);
    assert.equal(await bubble.getAttribute("aria-live"), "polite", "a tap may be announced");
    assert.equal(await bubble.count(), 1, "a tap does not dismiss it");
    assert.deepEqual(await inRow(page, ".now-row .hint"), hint, "the layout stays put");
    assert.deepEqual(await inRow(page, ".orb.taco-shell"), orbBox);
    await page.clock.runFor(7100);
    assert.equal(await bubble.getAttribute("aria-live"), "off", "the next automatic line is silent again");
  } finally {
    await page.context().close();
  }
});

test("the bubble keeps its size and place across lines, clear of the taco and the screen edge at 320 and 360", { timeout: 90_000 }, async () => {
  const who = await fakeUser(false, true);
  for (const width of [320, 360]) {
    const page = await open(who, { clock: true, level: 6, width });
    try {
      const bubble = page.locator(".now-row .taco-bubble");
      await bubble.waitFor({ timeout: 5000 });
      const hint = await inRow(page, ".now-row .hint");
      const body = (await bodyBox(page))!;
      const { gear } = await rects(page);
      const boxes: Rect[] = [];
      for (let i = 0; i < 3; i++) {
        await bubble.evaluate((n) => Promise.all(n.getAnimations().map((a) => a.finished)));
        const box = await inRow(page, ".now-row .taco-bubble");
        boxes.push(box);
        const rowBox = await boxOf(page.locator(".now-row"));
        const onScreen = { ...box, x: box.x + rowBox.x, y: box.y + rowBox.y };
        assert.ok(onScreen.x >= body.x + body.width, `${width}: clear of the taco`);
        assert.ok(onScreen.x + onScreen.width <= width, `${width}: inside the screen`);
        assert.ok(box.y + box.height <= hint.y, `${width}: above the hint ${JSON.stringify([box, hint])}`);
        for (const [id, parts] of Object.entries(gear)) assert.ok(!parts.some((part) => overlaps(part, onScreen)), `${width}: ${id} is clear of the bubble`);
        if (i === 0) await shot(page, `bubble-${width}`);
        await page.clock.runFor(7100);
      }
      assert.ok(boxes.every((b) => b.x === boxes[0].x && b.y === boxes[0].y && b.width === boxes[0].width), "same place and width for every line");
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${width}: no sideways scroll`);
      assert.deepEqual(await inRow(page, ".now-row .hint"), hint, "the hint does not move");
    } finally {
      await page.context().close();
    }
  }
});

test("the rotation stops off the Now tab and resumes when you come back, with one timer", { timeout: 60_000 }, async () => {
  const page = await open(await fakeUser(false, true), { clock: true });
  try {
    const tab = (name: string) => page.locator(".tabbar").getByRole("button", { name, exact: true }).click();
    await page.locator(".now-row .taco-bubble").waitFor({ timeout: 5000 });
    await page.clock.runFor(7100);
    const before = (await bubbleText(page))!;
    await tab("Events");
    await page.clock.runFor(30_000);
    await tab("Now");
    assert.equal(await bubbleText(page), before, "nothing rotated while away");
    await page.clock.runFor(7100);
    assert.notEqual(await bubbleText(page), before, "the rotation is back");
    // Re-renders must not stack timers: a few round trips still move one line per interval.
    for (let i = 0; i < 3; i++) { await tab("Events"); await tab("Now"); }
    const start = (await bubbleText(page))!;
    await page.clock.runFor(7100);
    const after = (await bubbleText(page))!;
    assert.notEqual(after, start);
    await page.clock.runFor(7100);
    assert.notEqual(await bubbleText(page), after);
    assert.equal(await page.locator(".taco-bubble").count(), 1);
  } finally {
    await page.context().close();
  }
});

test("a pet says what the taco needs right away, at most once every 20 seconds, polite, clear of the geared taco", { timeout: 90_000 }, async () => {
  const page = await open(await fakeUser(), { level: 6, date: DAY2 });
  try {
    let box = await boxOf(orb(page));
    const press = async () => {
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(700);
      await page.mouse.up();
    };
    const bubble = page.locator(".now-row .taco-bubble");
    await bubble.waitFor({ timeout: 5000 });
    // Move off the hungry line first, so the pet is seen to bring it back.
    while ((await bubble.textContent()) === HUNGRY) await tapBubble(page);
    box = await boxOf(orb(page));
    const firstAt = Date.now();
    await press();
    await page.waitForFunction((hungry) => document.querySelector(".taco-bubble")?.textContent === hungry, HUNGRY, { timeout: 3000 });
    assert.equal(await bubble.getAttribute("aria-live"), "polite");
    const talk = (await bubble.boundingBox())!;
    const body = (await bodyBox(page))!;
    assert.ok(talk.x >= body.x + body.width, "the bubble does not overlap the taco and its gear");
    await shot(page, "bubble-after-pet");
    await tapBubble(page);
    const moved = await bubble.textContent();
    assert.notEqual(moved, HUNGRY);
    await press();
    await page.waitForTimeout(500);
    assert.equal(await bubble.textContent(), moved, "a second pet inside 20 seconds changes nothing");
    await page.waitForTimeout(Math.max(0, 21_000 - (Date.now() - firstAt)));
    while ((await bubble.textContent()) === HUNGRY) await tapBubble(page);
    box = await boxOf(orb(page));
    await press();
    await page.waitForFunction((hungry) => document.querySelector(".taco-bubble")?.textContent === hungry, HUNGRY, { timeout: 3000 });
  } finally {
    await page.context().close();
  }
});

test("under reduced motion the bubble swaps lines instantly with no pop", { timeout: 60_000 }, async () => {
  const page = await open(await fakeUser(), { reduced: true, date: DAY2 });
  try {
    const bubble = page.locator(".now-row .taco-bubble");
    await bubble.waitFor({ timeout: 5000 });
    assert.equal(await bubble.evaluate((n) => getComputedStyle(n).animationName), "none");
    const first = await bubble.textContent();
    await tapBubble(page);
    assert.notEqual(await bubble.textContent(), first);
    assert.match((await bubble.textContent())!, LINE);
    assert.equal(await bubble.evaluate((n) => getComputedStyle(n).animationName), "none");
    assert.equal(await bubble.evaluate((n) => n.getAnimations().length), 0);
    await shot(page, "bubble-reduced-motion");
  } finally {
    await page.context().close();
  }
});

test("with motion on the bubble pops when the line changes", { timeout: 60_000 }, async () => {
  const page = await open(await fakeUser(), { date: DAY2 });
  try {
    const bubble = page.locator(".now-row .taco-bubble");
    await bubble.waitFor({ timeout: 5000 });
    await tapBubble(page);
    assert.equal(await bubble.evaluate((n) => getComputedStyle(n).animationName), "taco-bubble-pop");
  } finally {
    await page.context().close();
  }
});
