import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { SIZES, UA, openYou, openYouSection, testEmail, useHangry } from "./harness.js";
import { skipWhatsNew } from "./whats-new-seen.js";

// Tue 8 Dec 2026, 12:00 in Berlin. The server and the page share this clock unless a test moves the page.
const NOW = Date.parse("2026-12-08T11:00:00Z");
const FEB = Date.parse("2027-02-10T11:00:00Z");
const SHOT_DIR = path.resolve("test/ui/screenshots/wrapped-2026");

const hangry = useHangry({ tz: "Europe/Berlin", now: () => NOW });

type Seeded = { token: string; circleId: string };

/** Alex, Bea and a circle through the real API. With history, plans and chat messages go in with SQL (they are older than the API allows). */
async function seed(history: boolean): Promise<Seeded> {
  const alex = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Alex" });
  const circle = (await hangry.call("POST", "/api/circles", alex.token, { name: "Friends" })).circle;
  const bea = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Bea", code: circle.inviteCode });
  if (history) {
    await hangry.call("POST", "/api/socials", alex.token, { note: "Coffee", place: "Cafe", lat: 48.1, lng: 11.5 });
    addHistory(circle.id, alex.user.id, bea.user.id);
  }
  return { token: alex.token, circleId: circle.id };
}

function addHistory(circleId: string, alex: string, bea: string) {
  const db = hangry.db;
  const stamp = Math.random().toString(36).slice(2, 8);
  const plan = (name: string, creator: string, day: string, who: string[]) => {
    const id = `${name}-${stamp}`;
    db.prepare("INSERT INTO plans (id, circle_id, creator_id, note, for_date, created_at) VALUES (?, ?, ?, 'Picnic', ?, ?)").run(id, circleId, creator, day, NOW - 60 * 86_400_000);
    db.prepare("INSERT OR IGNORE INTO plan_circles (plan_id, circle_id, added_at) VALUES (?, ?, ?)").run(id, circleId, NOW);
    for (const user of who) db.prepare("INSERT INTO plan_joins (plan_id, user_id, joined_at, reply) VALUES (?, ?, ?, 'coming')").run(id, user, NOW);
  };
  plan("p1", bea, "2026-10-17", [bea, alex]);
  plan("p2", alex, "2026-11-07", [alex, bea]);
  plan("p3", bea, "2026-11-14", [bea, alex]);
  const chat = `chat-${stamp}`;
  db.prepare("INSERT INTO chats (id, circle_id, kind, ref_id, created_at) VALUES (?, ?, 'circle', '', ?)").run(chat, circleId, NOW);
  for (const [index, kind] of ["text", "gif", "photo"].entries()) {
    db.prepare("INSERT INTO messages (id, chat_id, user_id, body, kind, created_at) VALUES (?, ?, ?, 'hi', ?, ?)").run(`m${index}-${stamp}`, chat, alex, kind, NOW - 86_400_000);
  }
}

async function open(seeded: Seeded, size: readonly [number, number], opts: { clock?: number; scheme?: "dark" | "light"; reduced?: boolean } = {}): Promise<Page> {
  hangry.confirmEmails();
  const context = await hangry.browser.newContext({
    viewport: { width: size[0], height: size[1] },
    isMobile: true,
    hasTouch: true,
    userAgent: UA,
    colorScheme: opts.scheme ?? "dark",
    reducedMotion: opts.reduced ? "reduce" : "no-preference",
  });
  await skipWhatsNew(context);
  const page = await context.newPage();
  await page.clock.setFixedTime(opts.clock ?? NOW);
  await page.goto(`${hangry.baseUrl}/robots.txt`);
  await page.evaluate(({ value, circle }) => {
    localStorage.clear();
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_circle", circle);
    localStorage.setItem("fn_installed", "1");
    localStorage.setItem("fn_install_later", String(Date.now()));
  }, { value: seeded.token, circle: seeded.circleId });
  await page.goto(hangry.baseUrl);
  await page.locator(".home-chips").waitFor();
  return page;
}

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`), animations: "disabled" });
}

const story = (page: Page) => page.getByRole("dialog", { name: "Your 2026 Wrapped story" });
const card = (page: Page) => story(page).locator(".wrapped-card");
const entry = (page: Page) => page.locator(".wrapped-entry");

async function progress(page: Page): Promise<[number, number]> {
  const bar = story(page).getByRole("progressbar");
  return [Number(await bar.getAttribute("aria-valuenow")), Number(await bar.getAttribute("aria-valuemax"))];
}

/** Taps the right two thirds of the stage, or the left third. */
async function tap(page: Page, side: "next" | "back") {
  const box = await story(page).locator(".wrapped-stage").boundingBox();
  assert.ok(box);
  const x = box.x + box.width * (side === "next" ? 0.8 : 0.15);
  await page.mouse.click(x, box.y + box.height / 2);
}

async function waitForCard(page: Page, text: RegExp) {
  await card(page).filter({ hasText: text }).waitFor();
}

/** On the awards card: the viewer's line is highlighted, the other is not, nothing scrolls sideways. Takes a shot. */
async function checkAwards(page: Page, name: string) {
  const lines = card(page).locator(".wrapped-awards p");
  assert.deepEqual(await lines.allInnerTexts(), ["🏆 Top host: Bea, 2 plans", "🏆 Top joiner: You, 3 plans"]);
  assert.deepEqual(await lines.evaluateAll((all) => all.map((line) => line.className)), ["", "me"]);
  const weights = await lines.evaluateAll((all) => all.map((line) => Number(getComputedStyle(line).fontWeight)));
  assert.ok(weights[1] > weights[0], "the viewer's line is bold");
  assert.equal(await card(page).evaluate((node) => node.scrollWidth > node.clientWidth), false, "no sideways scroll");
  await shot(page, name);
}

test("You and the direct link open the story with the favourite category", { timeout: 120_000 }, async () => {
  const seeded = await seed(true);
  hangry.db.prepare("UPDATE plans SET category = 'coffee' WHERE circle_id = ?").run(seeded.circleId);
  const page = await open(seeded, SIZES[1]);
  try {
    await openYou(page);
    await page.locator(".page").getByRole("button", { name: "Your 2026 Wrapped", exact: true }).click();
    await waitForCard(page, /Your 2026 Wrapped/);
    for (let i = 0; i < 8; i += 1) await tap(page, "next");
    await waitForCard(page, /Your favourite category[\s\S]*coffee/);
    await shot(page, "favourite-category");
    await tap(page, "next");
    await waitForCard(page, /Favourite category\s*coffee/);
    await shot(page, "category-summary");
    await page.goto(`${hangry.baseUrl}/wrapped/2026`);
    await waitForCard(page, /Your 2026 Wrapped/);
    assert.equal(new URL(page.url()).pathname, "/");
  } finally {
    await page.context().close();
  }
});

test("December: the card on Now opens the story, tapping walks every card, and the summary has the numbers", { timeout: 120_000 }, async () => {
  const page = await open(await seed(true), SIZES[1]);
  try {
    await entry(page).waitFor();
    await shot(page, "home-card");
    await entry(page).getByRole("button", { name: "Open Wrapped", exact: true }).click();
    await story(page).waitFor();
    assert.equal(await page.evaluate(() => document.activeElement?.id), "wrapped-view", "focus moves into the story");
    const expected = [
      /Your 2026 Wrapped/, /3\s*plans joined\. And you hosted 1\./, /1\s*time you told friends/, /3\s*messages sent/,
      /Bea, 3 together/, /Friends[\s\S]*Top host: Bea, 2 plans[\s\S]*Top joiner: You, 3 plans/,
      /November[\s\S]*Saturday is your day/, /1\s*circle to hang out in\. 1 new this year\./, /All in one place/,
    ];
    for (const [index, pattern] of expected.entries()) {
      await waitForCard(page, pattern);
      assert.deepEqual(await progress(page), [index + 1, expected.length]);
      if (index === 3) await shot(page, "messages");
      if (index === 5) await checkAwards(page, "awards");
      if (index < expected.length - 1) await tap(page, "next");
    }
    await shot(page, "summary");
    const summary = (await card(page).innerText()).replace(/\s+/g, " ");
    for (const part of ["Plans joined 3", "Plans hosted 1", "Free now presses 1", "Messages sent 3", "Circles 1", "Circles joined 1", "Top buddy Bea", "Busiest month November", "Busiest day Saturday"]) {
      assert.ok(summary.includes(part), `${part} in: ${summary}`);
    }
    assert.match(summary, /Plans are only kept for 90 days.*since 9 September 2026/);
    await tap(page, "next");
    assert.deepEqual(await progress(page), [9, 9], "the last card stays put");
    await tap(page, "back");
    assert.deepEqual(await progress(page), [8, 9]);
    await page.keyboard.press("Escape");
    await story(page).waitFor({ state: "detached" });
    await entry(page).waitFor();
  } finally {
    await page.context().close();
  }
});

test("the story answers keys and swipes, and the close button leaves it", { timeout: 120_000 }, async () => {
  const page = await open(await seed(true), SIZES[1]);
  try {
    await entry(page).getByRole("button", { name: "Open Wrapped", exact: true }).click();
    await story(page).waitFor();
    await waitForCard(page, /Your 2026 Wrapped/);
    await page.keyboard.press("ArrowRight");
    assert.deepEqual(await progress(page), [2, 9]);
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowLeft");
    assert.deepEqual(await progress(page), [2, 9]);
    const box = await story(page).locator(".wrapped-stage").boundingBox();
    assert.ok(box);
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width * 0.8, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.2, y, { steps: 6 });
    await page.mouse.up();
    assert.deepEqual(await progress(page), [3, 9], "a swipe left is one step forward");
    await page.mouse.move(box.x + box.width * 0.2, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.8, y, { steps: 6 });
    await page.mouse.up();
    assert.deepEqual(await progress(page), [2, 9], "a swipe right is one step back");
    await story(page).getByRole("button", { name: "Close Wrapped", exact: true }).click();
    await story(page).waitFor({ state: "detached" });
    await entry(page).waitFor();
  } finally {
    await page.context().close();
  }
});

test("dismissing the card hides it for good, and the Account row still opens Wrapped", { timeout: 120_000 }, async () => {
  const page = await open(await seed(true), SIZES[1]);
  try {
    await entry(page).getByRole("button", { name: "Dismiss Wrapped", exact: true }).click();
    await entry(page).waitFor({ state: "detached" });
    assert.equal(await page.evaluate(() => localStorage.getItem("fn_wrapped_dismissed_2026")), "1");
    await page.reload();
    await page.locator(".home-chips").waitFor();
    await page.waitForTimeout(500);
    assert.equal(await entry(page).count(), 0, "still hidden after a reload");
    await openYouSection(page, "Account");
    await page.locator(".you-section").getByRole("button", { name: "Your 2026 Wrapped", exact: true }).click();
    await story(page).waitFor();
    await waitForCard(page, /Your 2026 Wrapped/);
    await shot(page, "from-account");
  } finally {
    await page.context().close();
  }
});

test("in February the card is gone, but the Account row still opens Wrapped", { timeout: 120_000 }, async () => {
  const page = await open(await seed(true), SIZES[1], { clock: FEB });
  try {
    await page.waitForTimeout(500);
    assert.equal(await entry(page).count(), 0, "outside December and January there is no card");
    await openYou(page);
    assert.equal(await page.locator(".page").getByRole("button", { name: "Your 2026 Wrapped", exact: true }).count(), 0);
    await openYouSection(page, "Account");
    await page.locator(".you-section").getByRole("button", { name: "Your 2026 Wrapped", exact: true }).click();
    await story(page).waitFor();
    await waitForCard(page, /Your 2026 Wrapped/);
    await tap(page, "next");
    await waitForCard(page, /plans joined/);
  } finally {
    await page.context().close();
  }
});

test("a quiet year shows the intro and a friendly summary", { timeout: 120_000 }, async () => {
  const page = await open(await seed(false), SIZES[1]);
  try {
    await entry(page).getByRole("button", { name: "Open Wrapped", exact: true }).click();
    await waitForCard(page, /Your 2026 Wrapped/);
    assert.deepEqual(await progress(page), [1, 2]);
    await tap(page, "next");
    await waitForCard(page, /A quiet year/);
    await shot(page, "quiet");
  } finally {
    await page.context().close();
  }
});

test("with reduced motion the card swaps with no animation", { timeout: 120_000 }, async () => {
  const page = await open(await seed(true), SIZES[1], { reduced: true });
  try {
    await entry(page).getByRole("button", { name: "Open Wrapped", exact: true }).click();
    await waitForCard(page, /Your 2026 Wrapped/);
    const names = () => page.evaluate(() => [".wrapped-card", ".wrapped-kicker"].map((selector) => getComputedStyle(document.querySelector(selector)!).animationName));
    assert.deepEqual(await names(), ["none", "none"]);
    await tap(page, "next");
    await waitForCard(page, /plans joined/);
    assert.deepEqual(await names(), ["none", "none"]);
  } finally {
    await page.context().close();
  }
});

for (const size of SIZES) {
  for (const scheme of ["dark", "light"] as const) {
    test(`the story fits and reads in ${scheme} at ${size[0]}x${size[1]}`, { timeout: 120_000 }, async () => {
      const page = await open(await seed(true), size, { scheme });
      try {
        await entry(page).getByRole("button", { name: "Open Wrapped", exact: true }).click();
        await waitForCard(page, /Your 2026 Wrapped/);
        await shot(page, `intro-${scheme}-${size[0]}`);
        for (const _ of Array(4)) await tap(page, "next");
        await waitForCard(page, /Bea, 3 together/);
        await shot(page, `buddies-${scheme}-${size[0]}`);
        await tap(page, "next");
        await waitForCard(page, /Top host: Bea/);
        await checkAwards(page, `awards-${scheme}-${size[0]}`);
        for (const _ of Array(3)) await tap(page, "next");
        await waitForCard(page, /All in one place/);
        await shot(page, `summary-${scheme}-${size[0]}`);
        const fits = await page.evaluate(() => {
          const view = document.querySelector(".wrapped-card")!;
          const close = document.querySelector(".wrapped-close")!.getBoundingClientRect();
          return { overflowX: view.scrollWidth > view.clientWidth, tall: close.width >= 44 && close.height >= 44 };
        });
        assert.deepEqual(fits, { overflowX: false, tall: true });
      } finally {
        await page.context().close();
      }
    });
  }
}
