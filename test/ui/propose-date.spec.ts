import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { addDays, isoDate } from "../../src/lib/time.js";
import { skipWhatsNew } from "./whats-new-seen.js";
import { SIZES, UA, testEmail, useHangry } from "./harness.js";

const TZ = "Europe/Berlin";
const SHOT_DIR = path.resolve("test/ui/screenshots/propose-date");

const hangry = useHangry({ tz: TZ });
const { call } = hangry;

async function phone(token: string, width: number, height: number): Promise<Page> {
  const context = await hangry.browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, userAgent: UA });
  await skipWhatsNew(context);
  await context.addInitScript((value) => {
    localStorage.setItem("fn_install_later", String(Date.now()));
    localStorage.setItem("fn_token", value);
  }, token);
  await context.route("https://*.tile.openstreetmap.org/**", (route) => route.fulfill({ status: 204, body: "" }));
  return context.newPage();
}

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  const size = page.viewportSize()!;
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}-${size.width}x${size.height}.png`) });
}

async function setup(note: string, width: number) {
  const host = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: `Hana ${width}` });
  const { circle } = await call("POST", "/api/circles", host.token, { name: `Crew ${width}` });
  const member = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: `Finn ${width}`, code: circle.inviteCode });
  const made = (await call("POST", "/api/plans", host.token, { note, time: "19:30", date: addDays(isoDate(Date.now(), TZ), 1) })).plan;
  return { host, member, made };
}

async function planOf(token: string, id: string) {
  return (await call("GET", "/api/plans", token)).plans.find((row: { id: string }) => row.id === id);
}

for (const [width, height] of SIZES) {
  test(`at ${width}: a member proposes a date, the host accepts, and the plan moves`, { timeout: 120_000 }, async () => {
    const note = `Board games ${width}`;
    const { host, member, made } = await setup(note, width);
    const target = addDays(isoDate(Date.now(), TZ), 4);

    const memberPage = await phone(member.token, width, height);
    try {
      await memberPage.goto(hangry.baseUrl);
      const card = memberPage.locator(".card-plan", { hasText: note });
      await card.getByRole("button", { name: /^More for / }).click();
      await memberPage.getByRole("menuitem", { name: "Propose new date" }).waitFor();
      await shot(memberPage, "card-menu");
      await memberPage.keyboard.press("Escape");
      await memberPage.getByRole("menuitem", { name: "Propose new date" }).waitFor({ state: "detached" });
      await card.locator(".card-body").click();
      const detail = memberPage.getByRole("dialog", { name: "Details" });
      await detail.getByRole("button", { name: "Propose new date" }).click();
      const sheet = memberPage.getByRole("dialog", { name: "Propose new date" });
      await sheet.getByRole("button", { name: "Pick a date" }).click();
      await sheet.locator("#propose-date").fill(target);
      await sheet.locator("#propose-note").fill("Friday works better");
      await shot(memberPage, "propose-sheet");
      await sheet.getByRole("button", { name: "Send proposal" }).click();
      await sheet.waitFor({ state: "detached" });
    } finally {
      await memberPage.context().close();
    }
    assert.equal((await planOf(host.token, made.id)).proposals.length, 1);

    const hostPage = await phone(host.token, width, height);
    try {
      await hostPage.goto(hangry.baseUrl);
      await hostPage.locator(".card-plan", { hasText: note }).getByRole("button", { name: "Open details" }).click();
      const detail = hostPage.getByRole("dialog", { name: "Details" });
      await detail.getByText("Proposed dates").waitFor();
      await detail.getByText(/Finn \d+ proposed/).waitFor();
      await detail.getByText("Friday works better").waitFor();
      assert.equal(await detail.getByRole("button", { name: "Propose new date" }).count(), 0, "the host never proposes on their own plan");
      await shot(hostPage, "host-proposal");
      await detail.getByRole("button", { name: "Accept" }).click();
      await detail.getByText("Proposed dates").waitFor({ state: "detached" });
      await shot(hostPage, "host-accepted");
    } finally {
      await hostPage.context().close();
    }

    const moved = await planOf(host.token, made.id);
    assert.equal(moved.forDate, target);
    assert.equal(moved.proposals.length, 0);

    const again = await phone(member.token, width, height);
    try {
      await again.goto(hangry.baseUrl);
      await again.locator(".card-plan", { hasText: note }).locator(".card-body").click();
      await again.getByRole("dialog", { name: "Details" }).locator(".sheet-head").getByText(moved.whenLabel).waitFor();
      await shot(again, "member-after-accept");
    } finally {
      await again.context().close();
    }
  });

  test(`at ${width}: the host dismisses and the date stays`, { timeout: 120_000 }, async () => {
    const note = `Walk ${width}`;
    const { host, member, made } = await setup(note, width);
    const target = addDays(isoDate(Date.now(), TZ), 4);
    await call("POST", `/api/plans/${made.id}/proposals`, member.token, { date: target });

    const hostPage = await phone(host.token, width, height);
    try {
      await hostPage.goto(hangry.baseUrl);
      await hostPage.locator(".card-plan", { hasText: note }).getByRole("button", { name: "Open details" }).click();
      const detail = hostPage.getByRole("dialog", { name: "Details" });
      await detail.getByRole("button", { name: "Dismiss" }).click();
      await detail.getByText("Proposed dates").waitFor({ state: "detached" });
      await shot(hostPage, "dismiss-after");
    } finally {
      await hostPage.context().close();
    }

    const kept = await planOf(host.token, made.id);
    assert.equal(kept.forDate, made.forDate);
    assert.equal(kept.proposals.length, 0);
  });
}
