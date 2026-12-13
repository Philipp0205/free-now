import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { skipWhatsNew } from "./whats-new-seen.js";
import { UA, useHangry } from "./harness.js";
import { testEmail } from "../http.js";

// Fake people and messages only. Screenshots go to test/ui/screenshots/chat-tweaks (gitignored).
const SHOT_DIR = path.resolve("test/ui/screenshots/chat-tweaks");
const hangry = useHangry({ tz: "UTC" });

type Person = { token: string; user: { id: string } };

/** Alice and Bea share one circle. */
async function seed(): Promise<{ alice: Person; bea: Person }> {
  const alice = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Alice" });
  const { circle } = await hangry.call("POST", "/api/circles", alice.token, { name: "Testers" });
  const bea = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Bea", code: circle.inviteCode });
  hangry.confirmEmails();
  return { alice, bea };
}

async function phone(token: string, width: number, height: number, colorScheme: "dark" | "light"): Promise<Page> {
  const context = await hangry.browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, userAgent: UA, colorScheme, serviceWorkers: "block" });
  await skipWhatsNew(context);
  await context.addInitScript((value) => {
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_install_later", String(Date.now()));
    localStorage.setItem("fn_installed", "1");
  }, token);
  const page = await context.newPage();
  await page.goto(hangry.baseUrl);
  await page.locator("nav.tabbar").waitFor();
  return page;
}

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

const chatTab = (page: Page) => page.locator("nav.tabbar button.tab").nth(2);

test("the mute bell toggles, keeps a 44px target and says its state", { timeout: 90_000 }, async () => {
  const { alice } = await seed();
  const page = await phone(alice.token, 390, 844, "light");
  try {
    await chatTab(page).click();
    const bell = page.locator(".chat-head .chat-mute");
    await bell.waitFor();
    assert.equal(await bell.innerText(), "", "an icon, no text");
    assert.equal(await bell.getAttribute("aria-label"), "Mute chat");
    assert.equal(await bell.getAttribute("aria-pressed"), "false");
    assert.ok((await bell.boundingBox())!.height >= 44 && (await bell.boundingBox())!.width >= 44);
    const open = await bell.locator("svg path").count();
    await shot(page, "bell-on");
    await bell.click();
    await page.getByRole("button", { name: "Unmute chat", exact: true }).waitFor();
    assert.equal(await bell.getAttribute("aria-pressed"), "true");
    assert.equal(await bell.locator("svg path").count(), open + 1, "the muted bell has a slash");
    await shot(page, "bell-off");
    await bell.click();
    await page.getByRole("button", { name: "Mute chat", exact: true }).waitFor();
    assert.equal(await bell.getAttribute("aria-pressed"), "false");
  } finally {
    await page.context().close();
  }
});

for (const width of [320, 390]) {
  test(`the Private messages button fits next to the title and the bell at ${width}px`, { timeout: 90_000 }, async () => {
    const { alice, bea } = await seed();
    await hangry.call("POST", `/api/dms/${alice.user.id}/chat`, bea.token, { text: "hi Alice" });
    const page = await phone(alice.token, width, 844, "dark");
    try {
      await chatTab(page).click();
      const button = page.getByRole("button", { name: "Private messages, 1 unread", exact: true });
      await button.waitFor();
      assert.match(await button.innerText(), /^Private messages\s*1$/);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(overflow <= 0, `page overflows by ${overflow}`);
      const m = (await button.boundingBox())!;
      const b = (await page.locator(".chat-head .chat-mute").boundingBox())!;
      const t = (await page.locator(".chat-head h1").boundingBox())!;
      assert.ok(m.x + m.width <= width, "button inside the screen");
      assert.ok(b.x + b.width <= m.x + 1, "bell does not overlap the button");
      assert.ok(t.width >= 40 && t.x + t.width <= b.x + 1, "title keeps room before the bell");
      await shot(page, `private-button-${width}`);
      await button.click();
      await page.locator(".dm-inbox h1", { hasText: "Private messages" }).waitFor();
      await page.locator(".dm-inbox").getByRole("button", { name: "Back", exact: true }).waitFor();
      assert.equal(await page.locator(".dm-inbox").getAttribute("aria-label"), "Private messages");
    } finally {
      await page.context().close();
    }
  });
}

/** The tab's two indicators: the number badge for private messages and the dot for the circle chat. */
async function indicators(page: Page) {
  const tab = chatTab(page);
  const badge = tab.locator(".badge");
  const dot = tab.locator(".tab-dot");
  return { tab, badge, dot };
}

for (const scheme of ["dark", "light"] as const) {
  test(`the Chat tab shows the number for private messages and the dot for the circle chat, ${scheme}`, { timeout: 150_000 }, async () => {
    const dmOnly = await seed();
    await hangry.call("POST", `/api/dms/${dmOnly.bea.user.id}/chat`, dmOnly.alice.token, { text: "hello Bea" });
    const circleOnly = await seed();
    await hangry.call("POST", "/api/circles/chat", circleOnly.alice.token, { text: "hello circle" });
    const both = await seed();
    await hangry.call("POST", `/api/dms/${both.bea.user.id}/chat`, both.alice.token, { text: "hello Bea" });
    await hangry.call("POST", `/api/dms/${both.bea.user.id}/chat`, both.alice.token, { text: "again" });
    await hangry.call("POST", "/api/circles/chat", both.alice.token, { text: "hello circle" });

    const page = await phone(dmOnly.bea.token, 360, 640, scheme);
    const second = await phone(circleOnly.bea.token, 360, 640, scheme);
    const third = await phone(both.bea.token, 360, 640, scheme);
    try {
      const a = await indicators(page);
      await a.badge.waitFor();
      assert.equal(await a.badge.innerText(), "1");
      assert.equal(await a.badge.getAttribute("aria-label"), "1 new private message");
      assert.equal(await a.dot.count(), 0, "no circle dot with only a private message");
      assert.equal(await a.tab.getAttribute("aria-label"), "Chat, 1 private message");
      await shot(page, `nav-dm-only-${scheme}`);

      const b = await indicators(second);
      await b.dot.waitFor();
      assert.equal(await b.dot.innerText(), "", "the dot has no number");
      assert.equal(await b.dot.getAttribute("aria-label"), "New circle messages");
      assert.equal(await b.badge.count(), 0, "no number for circle chat");
      assert.equal(await b.tab.getAttribute("aria-label"), "Chat, new circle messages");
      await shot(second, `nav-circle-only-${scheme}`);

      const c = await indicators(third);
      await c.badge.waitFor();
      await c.dot.waitFor();
      assert.equal(await c.badge.innerText(), "2");
      assert.equal(await c.badge.getAttribute("aria-label"), "2 new private messages");
      assert.equal(await c.tab.getAttribute("aria-label"), "Chat, 2 private messages, new circle messages");
      const badgeBox = (await c.badge.boundingBox())!;
      const dotBox = (await c.dot.boundingBox())!;
      assert.ok(dotBox.x + dotBox.width <= badgeBox.x, "the dot sits left of the badge, apart from it");
      const ring = await c.dot.evaluate((n) => getComputedStyle(n).boxShadow);
      assert.notEqual(ring, "none", "the dot has a ring against the tabbar");
      await shot(third, `nav-both-${scheme}`);
    } finally {
      await page.context().close();
      await second.context().close();
      await third.context().close();
    }
  });
}
