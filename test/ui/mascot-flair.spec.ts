import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { UA, useHangry } from "./harness.js";
import { skipWhatsNew } from "./whats-new-seen.js";
import { testEmail } from "../http.js";

const ADMIN = "a".repeat(32);
const hangry = useHangry({ env: { ADMIN_TOKEN: ADMIN } });
const SHOTS = new URL("./screenshots/mascot-flair/", import.meta.url);
const NAME = "Let friends know you're free now";
const FORMS = ["baby", "kid", "kid", "teen", "teen", "hero", "legendary"];
const HOOKS = [".t-face", ".t-eyes-open", ".t-eyes-closed", ".t-cheeks", ".t-arm", ".t-z", ".t-sparkle"];
const LINE = /^(\d+ friends? (is|are) free now|\d+ plans? coming up|Nothing planned yet .*|\d+ more events? to .+)$/;

type Who = { token: string; circleId: string; userId: string };
type Opts = { level?: number; seed?: Record<string, string>; date?: string; reduced?: boolean; keepBubble?: boolean };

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

test("every level shows the right form with all mood hooks and its own decorations", { timeout: 120_000 }, async () => {
  const who = await fakeUser();
  const widths: number[] = [];
  for (let level = 0; level <= 6; level++) {
    const page = await open(who, { level });
    try {
      const form = FORMS[level];
      assert.equal(await attr(page, "data-taco-form"), form);
      assert.equal(await attr(page, "data-taco-level"), String(level));
      assert.equal(await page.locator(`.orb.taco-shell .t-form.t-form-${form} > .t-body`).count(), 1);
      assert.equal(await page.locator(".orb.taco-shell .t-form").count(), 1);
      assert.equal(await page.locator(".orb.taco-shell .t-body > .t-deco").count(), 1);
      for (const hook of HOOKS) assert.ok((await page.locator(`.orb.taco-shell ${hook}`).count()) >= 1, `${form} ${hook}`);
      assert.equal(await page.locator(".orb.taco-shell .t-sparkle").count(), 3);
      assert.equal(await page.locator(".orb.taco-shell .t-aura-spark").count(), form === "legendary" ? 4 : 0);
      assert.equal(await page.locator(".orb.taco-shell .t-evolve").count(), 0, "first load is silent");
      assert.equal(await page.getByRole("button", { name: NAME }).count(), 1);
      widths.push((await page.locator(".orb.taco-shell .t-front").boundingBox())!.width);
      await shot(page, `level-${level}-${form}`);
    } finally {
      await page.context().close();
    }
  }
  assert.ok(widths[0] < widths[1] && widths[2] < widths[3] && widths[4] < widths[5] && widths[5] < widths[6], `widths ${widths}`);
});

test("evolving: a tier up flashes for a moment and stores the form, first load is silent", { timeout: 90_000 }, async () => {
  const who = await fakeUser();
  const silent = await open(who, { level: 3 });
  assert.equal(await silent.locator(".orb.taco-shell.t-evolving").count(), 0);
  assert.equal(await silent.evaluate(() => localStorage.getItem("fn_taco_form_seen")), "2");
  await silent.context().close();

  const page = await open(who, { level: 5, seed: { fn_taco_form_seen: "1" } });
  try {
    await page.locator(".orb.taco-shell.t-evolving").waitFor();
    assert.equal(await page.locator(".orb.taco-shell .t-evolve-spark").count(), 8);
    assert.equal(await orb(page).getAttribute("data-taco-form"), "hero");
    assert.equal(await page.evaluate(() => localStorage.getItem("fn_taco_form_seen")), "3");
    await shot(page, "evolve-flash");
    await page.locator(".orb.taco-shell.t-evolving").waitFor({ state: "detached", timeout: 4000 });
  } finally {
    await page.context().close();
  }
  const same = await open(who, { level: 5, seed: { fn_taco_form_seen: "3" } });
  assert.equal(await same.locator(".orb.taco-shell.t-evolving").count(), 0);
  await same.context().close();
  const junk = await open(who, { level: 5, seed: { fn_taco_form_seen: "bad" } });
  assert.equal(await junk.locator(".orb.taco-shell.t-evolving").count(), 0);
  await junk.context().close();
});

test("evolving under reduced motion is a static glow ring with no animation", { timeout: 60_000 }, async () => {
  const page = await open(await fakeUser(), { level: 6, reduced: true, seed: { fn_taco_form_seen: "0" } });
  try {
    await page.locator(".orb.taco-shell.t-evolving").waitFor();
    const style = (sel: string, prop: string) =>
      page.locator(`.orb.taco-shell ${sel}`).first().evaluate((n, p) => getComputedStyle(n)[p as "opacity"], prop);
    assert.equal(await style(".t-evolve-glow", "opacity"), "0.8");
    assert.equal(await style(".t-art", "animationName"), "none");
    assert.equal(await style(".t-evolve-spark", "animationName"), "none");
    assert.equal(await style(".t-evolve-spark", "opacity"), "0");
    assert.equal(await style(".t-aura-spark", "animationName"), "none");
    await shot(page, "evolve-reduced-motion");
    await page.locator(".orb.taco-shell.t-evolving").waitFor({ state: "detached", timeout: 4000 });
  } finally {
    await page.context().close();
  }
});

test("the legendary sparkles twinkle with motion on", { timeout: 60_000 }, async () => {
  const page = await open(await fakeUser(), { level: 6 });
  try {
    await page.waitForFunction(() => document.querySelector(".orb.taco-shell .t-aura-spark")?.getAnimations().some((a) => (a as CSSAnimation).animationName === "flair-twinkle"));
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
  test(`outfits: ${label} gives "${expected}" on the hero form`, { timeout: 60_000 }, async () => {
    const page = await open(await fakeUser(birthday), { level: 5, date });
    try {
      assert.equal(await attr(page, "data-taco-outfit"), expected);
      assert.equal(await attr(page, "data-taco-form"), "hero");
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

test("the speech bubble shows, keeps the layout, is dismissed by a tap and counts for the day", { timeout: 60_000 }, async () => {
  const page = await open(await fakeUser(), { keepBubble: true });
  try {
    const hint = page.locator(".now-row .hint");
    const before = await hint.boundingBox();
    const orbBefore = await orb(page).boundingBox();
    const bubble = page.locator(".now-row .taco-bubble");
    await bubble.waitFor({ timeout: 5000 });
    assert.equal(await bubble.getAttribute("role"), "status");
    assert.equal(await bubble.getAttribute("aria-live"), "polite");
    assert.match((await bubble.textContent())!, LINE);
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
    assert.equal(await bubble.evaluate((n) => getComputedStyle(n).animationName), "none");
    await shot(bad, "bubble-reduced-motion");
  } finally {
    await bad.context().close();
  }
});
