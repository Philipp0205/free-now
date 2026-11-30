import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Locator, Page } from "playwright-core";
import { skipWhatsNew } from "./whats-new-seen.js";
import { SIZES, UA, dismissPaymentReminder, testEmail, useHangry } from "./harness.js";

const TZ = "Europe/Berlin";
const SHOTS = path.resolve("test/ui/screenshots/circle-counts");
const hangry = useHangry({ tz: TZ });
const { call } = hangry;

type Person = { token: string; user: { id: string; name: string } };

async function signup(name: string, code?: string): Promise<Person> {
  return call("POST", "/api/auth/start", undefined, { email: testEmail(), name, ...(code ? { code } : {}) });
}

/**
 * Ana hosts Friends (home) and Climbing. Ben and Bea are only in Friends, Cleo and Cy only in Climbing,
 * Dan is in both. All of them are In on "Crag day", which is shared with both. "Walk" is Friends only.
 */
async function seed() {
  const ana = await signup("Ana");
  const friends = (await call("POST", "/api/circles", ana.token, { name: "Friends" })).circle;
  const climbing = (await call("POST", "/api/circles", ana.token, { name: "Climbing" })).circle;
  const ben = await signup("Ben", friends.inviteCode);
  const bea = await signup("Bea", friends.inviteCode);
  const cleo = await signup("Cleo", climbing.inviteCode);
  const cy = await signup("Cy", climbing.inviteCode);
  const dan = await signup("Dan", friends.inviteCode);
  await call("POST", "/api/circles/join", dan.token, { code: climbing.inviteCode });
  const crag = (await call("POST", `/api/plans?circle=${friends.id}`, ana.token, { note: "Crag day", time: "10:00" })).plan;
  await call("PATCH", `/api/plans/${crag.id}?circle=${friends.id}`, ana.token, { circleIds: [friends.id, climbing.id] });
  for (const [person, circle] of [[ben, friends], [bea, friends], [cleo, climbing], [cy, climbing], [dan, friends]] as const) {
    await call("POST", `/api/plans/${crag.id}/reply?circle=${circle.id}`, person.token, { reply: "in" });
  }
  await call("POST", `/api/plans?circle=${friends.id}`, ana.token, { note: "Walk", time: "12:00" });
  return { ana, ben, cleo, friends, climbing };
}

let seeded: ReturnType<typeof seed> | null = null;
const world = () => (seeded ??= seed());

async function phone(width: number, height: number, token: string, circleId: string, scheme: "dark" | "light" = "dark") {
  const context = await hangry.browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, userAgent: UA, timezoneId: TZ, colorScheme: scheme });
  await skipWhatsNew(context);
  await context.addInitScript(([value, circle]) => {
    localStorage.setItem("fn_install_later", String(Date.now()));
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_circle", circle);
  }, [token, circleId] as const);
  const page = await context.newPage();
  await page.goto(hangry.baseUrl);
  await dismissPaymentReminder(page);
  return page;
}

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOTS, { recursive: true });
  const size = page.viewportSize()!;
  await page.screenshot({ path: path.join(SHOTS, `${name}-${size.width}x${size.height}.png`) });
}

const card = (page: Page, note: string) => page.locator(".card-plan", { has: page.getByRole("heading", { name: note, exact: true }) });
const countsIn = (scope: Locator) => scope.getByRole("group", { name: /^People joining, by circle: / });

/** Opens the details sheet of a plan card and returns the sheet. */
async function openDetails(page: Page, note: string) {
  await card(page, note).locator(".card-body").click();
  const sheet = page.getByRole("dialog", { name: "Details", exact: true });
  await sheet.waitFor();
  return sheet;
}

for (const [width, height] of SIZES) {
  test(`at ${width}x${height}: a viewer in both circles sees the grouped counts on the card and in details`, { timeout: 90_000 }, async () => {
    const { ana, friends } = await world();
    const page = await phone(width, height, ana.token, friends.id);
    try {
      const line = countsIn(card(page, "Crag day"));
      await line.waitFor();
      assert.equal((await line.innerText()).trim(), "4 Friends · 2 Climbing joining");
      assert.equal((await card(page, "Crag day").locator(".plan-circles").innerText()).trim(), "Friends + Climbing", "the names line is unchanged");
      await line.scrollIntoViewIfNeeded();
      await shot(page, "card-both");
      const sheet = await openDetails(page, "Crag day");
      const inSheet = countsIn(sheet);
      assert.equal((await inSheet.innerText()).trim(), "4 Friends · 2 Climbing joining");
      assert.equal(await inSheet.getAttribute("aria-label"), "People joining, by circle: 4 Friends · 2 Climbing joining");
      await inSheet.scrollIntoViewIfNeeded();
      assert.ok(await inSheet.isVisible());
      await shot(page, "details-both");
    } finally {
      await page.context().close();
    }
  });
}

test("a single-circle plan has no counts line, on the card or in details", { timeout: 60_000 }, async () => {
  const { ana, friends } = await world();
  const page = await phone(360, 640, ana.token, friends.id);
  try {
    await card(page, "Walk").waitFor();
    assert.equal(await card(page, "Walk").locator(".circle-counts").count(), 0);
    const sheet = await openDetails(page, "Walk");
    assert.equal(await sheet.locator(".circle-counts").count(), 0);
    await shot(page, "single-circle");
  } finally {
    await page.context().close();
  }
});

test("a viewer in only one shared circle sees that circle and others, never the other name", { timeout: 90_000 }, async () => {
  const { ben, cleo, friends, climbing } = await world();
  const cases = [
    { who: ben, circle: friends.id, text: "4 Friends · 2 others joining", hidden: "Climbing" },
    { who: cleo, circle: climbing.id, text: "4 Climbing · 2 others joining", hidden: "Friends" },
  ];
  for (const item of cases) {
    const page = await phone(360, 640, item.who.token, item.circle);
    try {
      const line = countsIn(card(page, "Crag day"));
      await line.waitFor();
      assert.equal((await line.innerText()).trim(), item.text);
      const sheet = await openDetails(page, "Crag day");
      const inSheet = countsIn(sheet);
      assert.equal((await inSheet.innerText()).trim(), item.text);
      assert.ok(!(await inSheet.getAttribute("aria-label"))!.includes(item.hidden));
      await line.scrollIntoViewIfNeeded();
      await shot(page, `only-${item.who.user.name.toLowerCase()}`);
    } finally {
      await page.context().close();
    }
  }
});

test("a person in both circles counts once, and the light theme looks right", { timeout: 90_000 }, async () => {
  const { ana, friends } = await world();
  // Six people are In (Ana, Ben, Bea, Cleo, Cy, Dan). Dan is in both circles and is counted once, under Friends.
  const page = await phone(360, 640, ana.token, friends.id, "light");
  try {
    const line = countsIn(card(page, "Crag day"));
    await line.waitFor();
    const text = (await line.innerText()).trim();
    const total = [...text.matchAll(/(\d+) /g)].reduce((sum, match) => sum + Number(match[1]), 0);
    assert.equal(total, 6, text);
    await line.scrollIntoViewIfNeeded();
    await shot(page, "card-light");
    const sheet = await openDetails(page, "Crag day");
    await countsIn(sheet).scrollIntoViewIfNeeded();
    await shot(page, "details-light");
  } finally {
    await page.context().close();
  }
});
