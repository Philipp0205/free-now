import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { addDays } from "../../public/js/when.js";
import { skipWhatsNew } from "./whats-new-seen.js";
import { goToPlanStep, openWhenPanel, pickPerson, planStep } from "./plan-sheet.js";
import { UA, dismissPaymentReminder, useHangry } from "./harness.js";
import { testEmail } from "../http.js";

// The New plan sheet in 3 steps. Fake people and places only. Screenshots go to
// test/ui/screenshots/plan-stepper (gitignored).
const SHOT_DIR = path.resolve("test/ui/screenshots/plan-stepper");
const hangry = useHangry({ tz: "UTC" });
const { call } = hangry;
const SCHEMES = ["dark", "light"] as const;
const SIZES_UNDER_TEST = [[320, 568], [412, 915]] as const;
const HIT = { name: "Kino Lumen", address: "Fake Strasse 4", lat: 48.7674, lng: 9.1708, distanceM: 400 };
const today = () => new Date().toISOString().slice(0, 10);

/** Hana hosts a circle with Camille. */
async function seed() {
  const host = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Hana" });
  const { circle } = await call("POST", "/api/circles", host.token, { name: "Steps" });
  await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Camille", code: circle.inviteCode });
  hangry.confirmEmails();
  return { host, circle };
}

async function open(width: number, height: number, scheme: (typeof SCHEMES)[number], token: string, circleId: string): Promise<Page> {
  const context = await hangry.browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, userAgent: UA, colorScheme: scheme });
  await skipWhatsNew(context);
  await context.addInitScript(([value, circle]) => {
    localStorage.setItem("fn_install_later", String(Date.now()));
    localStorage.setItem("fn_installed", "1");
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_circle", circle);
  }, [token, circleId]);
  await context.route(/arcgisonline|tile\.openstreetmap|basemaps\.cartocdn|protomaps|\.pmtiles/, (route) => route.fulfill({ status: 204, body: "" }));
  const page = await context.newPage();
  await page.route("**/api/geocode?**", (route) => route.fulfill({ json: { results: [HIT] } }));
  await page.goto(hangry.baseUrl);
  await page.getByRole("heading", { name: "Now", exact: true, level: 1 }).waitFor();
  await dismissPaymentReminder(page);
  return page;
}

async function shot(page: Page, name: string, scheme: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}-${scheme}-w${page.viewportSize()!.width}.png`) });
}

/** Orb, then the Plan for later tab: the New plan sheet on step 1. */
async function openSheet(page: Page) {
  await page.getByRole("button", { name: "Let friends know you're free now" }).click();
  await page.locator("#sheet-tab-plan").click();
  await page.locator("form.sheet [role=progressbar]").waitFor();
}

/** Elements of the sheet that stick out past the left or right edge of the phone. */
async function overflowing(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const wide = window.innerWidth;
    const bad = [...document.querySelectorAll(".sheet *")].filter((node) => {
      const box = node.getBoundingClientRect();
      return box.width > 0 && (box.right > wide + 0.5 || box.left < -0.5);
    });
    const scroll = document.querySelector(".sheet-scroll");
    const names = bad.map((node) => `${node.tagName.toLowerCase()}.${(node as HTMLElement).className}#${node.id}`);
    if (scroll && scroll.scrollWidth > scroll.clientWidth + 1) names.push(`sheet-scroll ${scroll.scrollWidth}>${scroll.clientWidth}`);
    return names;
  });
}

async function createdPlan(page: Page, submit: () => Promise<void>) {
  const created = page.waitForResponse((response) => response.url().endsWith("/api/plans") && response.request().method() === "POST");
  await submit();
  const response = await created;
  assert.equal(response.status(), 201);
  return { posted: response.request().postDataJSON(), plan: (await response.json()).plan };
}

const dock = (page: Page, name: string) => page.locator(".sheet-dock").getByRole("button", { name, exact: true });
const header = async (page: Page) => (await page.locator(".plan-top-text").innerText()).trim();
const bar = (page: Page) => page.locator("form.sheet [role=progressbar]");

/** Every button of the sheet head and dock is a 44px target. */
async function assertTapTargets(page: Page, selector: string) {
  for (const node of await page.locator(selector).all()) {
    const box = await node.boundingBox();
    assert.ok(box && box.height >= 44 - 0.5 && box.width >= 44 - 0.5, `${selector} is ${box?.width}x${box?.height}`);
  }
}

for (const scheme of SCHEMES) {
  for (const [width, height] of SIZES_UNDER_TEST) {
    test(`three steps build a plan at ${width}x${height} in ${scheme}`, { timeout: 150_000 }, async () => {
      const { host, circle } = await seed();
      const page = await open(width, height, scheme, host.token, circle.id);
      try {
        const tomorrow = addDays(today(), 1);
        const title = `Kino: Dune 3 ${width}${scheme}`;
        await openSheet(page);

        // Step 1: What's the plan?
        assert.equal(await page.evaluate(() => document.activeElement?.id), "sheet-note", "the title is focused");
        assert.equal((await page.locator("#plan-step-heading").innerText()).trim(), "What's the plan?");
        assert.equal(await header(page), "New plan · 1 of 3");
        assert.equal(await bar(page).getAttribute("aria-valuemin"), "1");
        assert.equal(await bar(page).getAttribute("aria-valuemax"), "3");
        assert.equal(await bar(page).getAttribute("aria-valuenow"), "1");
        assert.equal(await bar(page).getAttribute("aria-label"), "Step 1 of 3");
        assert.equal(await bar(page).locator(".plan-seg.on").count(), 1);
        assert.equal(await page.locator("form.sheet").getByRole("button", { name: "Close", exact: true }).count(), 0, "step 1 has no Close button");
        assert.equal(await page.locator("#sheet-tab-plan").getAttribute("aria-selected"), "true");
        assert.equal(await page.locator(".sheet-intro .help").count(), 1, "the stays-up help shows on step 1");
        await assertTapTargets(page, "#sheet-tab-now, #sheet-tab-plan, #plan-next");
        const nameBox = page.getByRole("textbox", { name: "Plan name" });
        assert.equal(await nameBox.getAttribute("placeholder"), "Name your plan");
        assert.equal(await nameBox.getAttribute("maxlength"), "80");
        assert.equal(await page.locator("#plan-chip-category").innerText(), "Category");
        assert.equal(await page.locator(".event-photo-field .sheet-label").innerText(), "Photo (optional)");
        await shot(page, "step1-empty", scheme);

        // Next needs a name.
        await dock(page, "Next").click();
        await page.locator("#plan-name-error").waitFor();
        assert.equal((await page.locator("#plan-name-error").innerText()).trim(), "Name your plan first");
        assert.equal(await planStep(page), 1, "Next did not leave step 1");
        assert.equal(await page.evaluate(() => document.activeElement?.id), "sheet-note", "the title gets focus back");
        await shot(page, "step1-error", scheme);
        await nameBox.fill("   ");
        await dock(page, "Next").click();
        assert.equal(await planStep(page), 1, "a blank name does not count");

        await nameBox.fill(title);
        assert.equal(await page.locator("#plan-name-error").count(), 0, "typing clears the error");
        const category = page.locator("#plan-chip-category");
        assert.match(await category.innerText(), /^🎭 culture\s+AUTO$/);
        await category.click();
        await page.locator("#sheet-category").waitFor();
        assert.deepEqual(await overflowing(page), [], "nothing overflows on step 1");
        await shot(page, "step1-filled", scheme);
        await category.click();

        // Enter in the title goes on to step 2 and does not save.
        let saved = false;
        page.on("request", (request) => { if (request.method() === "POST" && request.url().endsWith("/api/plans")) saved = true; });
        await nameBox.press("Enter");
        await page.locator("#plan-when-panel").waitFor();
        assert.equal(await planStep(page), 2);
        assert.equal(saved, false, "Enter did not save the plan");

        // Step 2: When and where?
        assert.equal((await page.locator("#plan-step-heading").innerText()).trim(), "When and where?");
        assert.equal(await header(page), `${title} · 2 of 3`);
        assert.equal(await bar(page).getAttribute("aria-label"), "Step 2 of 3");
        assert.equal(await bar(page).locator(".plan-seg.on").count(), 2);
        assert.equal(await page.getByRole("button", { name: "Back", exact: true }).count(), 1, "steps 2 and 3 have Back");
        assert.equal(await page.locator(".where").count(), 1, "the place picker is always shown");
        assert.equal(await page.locator("#plan-end, #free-end-time").count(), 0, "End time moved to step 3");
        const panel = page.locator("#plan-when-panel");
        assert.equal(await panel.locator("label[for=plan-date]").innerText(), "Date");
        assert.equal(await panel.locator("label[for=plan-time]").innerText(), "Time");
        assert.equal(await panel.locator("#plan-date").getAttribute("type"), "date");
        assert.equal(await panel.locator("#plan-time").getAttribute("type"), "time");
        assert.equal(await panel.locator("#plan-date").inputValue(), addDays(today(), 3), "the date starts on the default day");
        assert.equal(await panel.locator("#plan-time").inputValue(), "", "the time starts empty (any time)");
        assert.equal(await panel.locator("#plan-date").getAttribute("min"), today(), "min is today");
        await panel.locator("#plan-date").fill(tomorrow);
        await panel.locator("#plan-time").fill("20:00");
        for (const field of await panel.locator("input").all()) {
          const box = await field.boundingBox();
          assert.ok(box && box.height >= 44, `input ${await field.getAttribute("id")} is ${box?.height} tall`);
        }
        await page.locator(".sheet button.where-row").click();
        await page.locator("#where-query").fill("Kino");
        await page.locator(".where-hit").click();
        await page.locator(".where-v", { hasText: HIT.name }).waitFor();
        assert.deepEqual(await overflowing(page), [], "nothing overflows on step 2");
        await assertTapTargets(page, ".plan-nav, #plan-next");
        await shot(page, "step2", scheme);

        // Back keeps every value.
        await page.getByRole("button", { name: "Back", exact: true }).click();
        assert.equal(await planStep(page), 1);
        assert.equal(await nameBox.inputValue(), title);
        assert.match(await category.innerText(), /^🎭 culture\s+AUTO$/);
        assert.equal(await page.evaluate(() => document.activeElement?.id), "sheet-note", "focus moves to the title");
        await dock(page, "Next").click();
        assert.equal(await panel.locator("#plan-date").inputValue(), tomorrow);
        assert.equal(await panel.locator("#plan-time").inputValue(), "20:00");
        await page.locator(".where-v", { hasText: HIT.name }).waitFor();

        // Step 3: Anything else?
        await dock(page, "Next").click();
        assert.equal(await planStep(page), 3);
        assert.equal((await page.locator("#plan-step-heading").innerText()).trim(), "Anything else?");
        assert.equal((await page.locator(".sheet-intro .help").innerText()).trim(), "All optional. Skip it and add the plan.");
        assert.equal(await header(page), `${title} · 3 of 3`);
        assert.equal(await dock(page, "Next").count(), 0, "the last step has no Next");
        assert.equal(await page.evaluate(() => document.activeElement?.id), "sheet-description", "focus moves to the description");
        assert.equal((await page.locator("#plan-add-who").innerText()).trim(), "Everyone");
        await page.locator("#sheet-description").fill("Popcorn on me");
        await page.locator("#sheet-link").fill("example.com/tickets");
        await page.locator("#plan-add-end").click();
        await page.locator("#free-end-time").fill("22:30");
        await page.locator("#plan-add-who").click();
        await pickPerson(page.locator("form.sheet .invite-field"), "camile", "Camille");
        assert.equal((await page.locator("#plan-add-who").innerText()).trim(), "1 person");
        assert.deepEqual(await overflowing(page), [], "nothing overflows on step 3");
        await shot(page, "step3", scheme);

        const { posted, plan } = await createdPlan(page, () => dock(page, "Add plan").click());
        assert.equal(posted.note, title);
        assert.equal(posted.date, tomorrow);
        assert.equal(posted.time, "20:00");
        assert.equal(posted.place, HIT.name);
        assert.equal(posted.description, "Popcorn on me");
        assert.equal(posted.link, "example.com/tickets");
        assert.equal(posted.category, null, "the category stays on Auto");
        assert.equal(posted.endsAt, "22:30");
        assert.deepEqual(plan.invitees.map((person: { name: string }) => person.name).sort(), ["Camille", "Hana"]);
        await page.locator("form.sheet").waitFor({ state: "detached" });
        const card = page.locator(".card-plan", { hasText: title });
        await card.waitFor();
        assert.ok((await card.innerText()).includes(HIT.name));
        await shot(page, "card", scheme);
      } finally {
        await page.context().close();
      }
    });
  }
}

test("Add plan now on step 2 saves like Add plan, and the close button and Escape leave the sheet", { timeout: 120_000 }, async () => {
  const { host, circle } = await seed();
  const page = await open(360, 640, "dark", host.token, circle.id);
  try {
    await openSheet(page);
    await page.locator("#sheet-note").fill("Quick plan");
    assert.equal(await dock(page, "Add plan now").count(), 0, "Add plan now only shows on step 2");
    await dock(page, "Next").click();
    await page.locator("#plan-when-panel").waitFor();
    await page.locator("#plan-date").fill(addDays(today(), 2));
    await shot(page, "step2-add-now", "dark");
    const { posted } = await createdPlan(page, () => dock(page, "Add plan now").click());
    assert.equal(posted.note, "Quick plan");
    assert.equal(posted.date, addDays(today(), 2));
    assert.equal(posted.time, null);
    await page.locator("form.sheet").waitFor({ state: "detached" });
    await page.locator(".card-plan", { hasText: "Quick plan" }).waitFor();

    // The scrim closes the sheet on step 1, and Escape closes it from any step.
    await openSheet(page);
    await page.locator("button.scrim").click({ position: { x: 5, y: 5 } });
    await page.locator("form.sheet").waitFor({ state: "detached" });
    await openSheet(page);
    assert.equal(await planStep(page), 1, "the sheet reopens on step 1");
    await goToPlanStep(page, 2);
    await page.keyboard.press("Escape");
    await page.locator("form.sheet").waitFor({ state: "detached" });
    await openSheet(page);
    assert.equal(await planStep(page), 1, "a reopened sheet starts on step 1 again");
    assert.equal(await page.locator("#sheet-note").inputValue(), "", "and with an empty title");
  } finally {
    await page.context().close();
  }
});

test("Any time, a picked time and a picked date save what the native inputs show", { timeout: 120_000 }, async () => {
  const { host, circle } = await seed();
  const page = await open(320, 568, "dark", host.token, circle.id);
  try {
    await openSheet(page);
    await page.locator("#sheet-note").fill("Spieleabend Any");
    assert.match(await page.locator("#plan-chip-category").innerText(), /^🎲 games\s+AUTO$/);
    await openWhenPanel(page);
    const panel = page.locator("#plan-when-panel");
    assert.equal(await panel.locator("#plan-time").inputValue(), "", "no time means Any time");
    await panel.locator("#plan-time").fill("18:00");
    await panel.locator("#plan-any-time").click();
    assert.equal(await panel.locator("#plan-time").inputValue(), "");
    const { posted: anyTime } = await createdPlan(page, async () => { await goToPlanStep(page, 3); await dock(page, "Add plan").click(); });
    assert.equal(anyTime.time, null);
    assert.equal(anyTime.date, addDays(today(), 3), "the default day is three days out");
    await page.locator("form.sheet").waitFor({ state: "detached" });
    await page.locator(".card-plan", { hasText: "Spieleabend Any" }).waitFor();

    await openSheet(page);
    await page.locator("#sheet-note").fill("Spieleabend Custom");
    await openWhenPanel(page);
    const far = addDays(today(), 20);
    await panel.locator("#plan-time").fill("17:45");
    const date = panel.locator("#plan-date");
    assert.equal(await date.getAttribute("min"), today());
    assert.equal(await date.getAttribute("max"), addDays(today(), 365));
    await date.fill(far);
    assert.equal(await panel.locator("#plan-time").inputValue(), "17:45", "picking a date keeps the time");
    assert.deepEqual(await overflowing(page), []);
    await shot(page, "pick-custom", "dark");
    const { posted: custom } = await createdPlan(page, async () => { await goToPlanStep(page, 3); await dock(page, "Add plan").click(); });
    assert.equal(custom.date, far);
    assert.equal(custom.time, "17:45");
  } finally {
    await page.context().close();
  }
});

test("an empty or past date stops Next and Add plan now on step 2", { timeout: 90_000 }, async () => {
  const { host, circle } = await seed();
  const page = await open(360, 640, "dark", host.token, circle.id);
  try {
    await openSheet(page);
    await page.locator("#sheet-note").fill("No date");
    await goToPlanStep(page, 2);
    for (const bad of ["", addDays(today(), -1)]) {
      await page.locator("#plan-date").fill(bad);
      await dock(page, "Next").click();
      await page.getByText("Pick a date from today on.").waitFor();
      assert.equal(await planStep(page), 2, "Next stays on step 2");
      await shot(page, bad ? "step2-past-date" : "step2-no-date", "dark");
      await dock(page, "Add plan now").click();
      await page.getByText("Pick a date from today on.").waitFor();
      assert.equal(await planStep(page), 2);
    }
  } finally {
    await page.context().close();
  }
});

test("a date from an availability poll preselects the date and time inputs", { timeout: 90_000 }, async () => {
  const { host, circle } = await seed();
  const day = addDays(today(), 5);
  await call("POST", `/api/circles/${circle.id}/availability-polls`, host.token, { title: "Game night", options: [{ date: day, time: "19:00" }, { date: addDays(today(), 6) }] });
  const page = await open(360, 640, "dark", host.token, circle.id);
  try {
    await page.locator(".ap-option").first().getByRole("button", { name: "Make it a plan" }).click();
    await goToPlanStep(page, 2, "Game night");
    assert.equal(await page.locator("#plan-date").inputValue(), day);
    assert.equal(await page.locator("#plan-time").inputValue(), "19:00");
    await shot(page, "step2-from-poll", "dark");
  } finally {
    await page.context().close();
  }
});

test("the sheet has the Now tab, Share my location is remembered, and the Free now sheet is unchanged", { timeout: 90_000 }, async () => {
  const { host, circle } = await seed();
  const page = await open(360, 640, "dark", host.token, circle.id);
  try {
    await openSheet(page);
    await goToPlanStep(page, 3);
    const share = page.getByRole("button", { name: "Share my location", exact: true });
    assert.equal(await share.getAttribute("aria-pressed"), "false");
    await share.click();
    assert.equal(await share.getAttribute("aria-pressed"), "true");
    assert.equal(await page.evaluate(() => localStorage.getItem("fn_share_location")), "1");
    await share.click();
    assert.equal(await page.evaluate(() => localStorage.getItem("fn_share_location")), "0");
    await goToPlanStep(page, 1);
    await page.locator("#sheet-tab-now").click();
    await page.locator("form.sheet .segment").getByRole("button", { name: "Now", exact: true }).waitFor();
    assert.equal(await page.locator("form.sheet [role=progressbar]").count(), 0, "no progress bar on the Free now sheet");
    assert.equal(await page.locator(".plan-top").count(), 0, "no step header on the Free now sheet");
    assert.equal((await page.locator(".sheet h2").innerText()).trim(), "Free now");
    assert.equal(await page.locator(".sheet-dock").getByRole("button", { name: "I'm free", exact: true }).count(), 1);
    assert.equal(await page.locator(".sheet-dock").getByRole("button", { name: "Next", exact: true }).count(), 0);
    assert.equal(await page.getByRole("button", { name: "More options", exact: true }).count(), 1);
    await shot(page, "free-now-unchanged", "dark");
  } finally {
    await page.context().close();
  }
});
