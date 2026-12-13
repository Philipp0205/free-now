import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { skipWhatsNew } from "./whats-new-seen.js";
import { UA, useHangry } from "./harness.js";
import { testEmail } from "../http.js";

// Fake people and messages only. Screenshots go to test/ui/screenshots/private-messages (gitignored).
const SHOT_DIR = path.resolve("test/ui/screenshots/private-messages");
const hangry = useHangry({ tz: "UTC" });
const EMPTY = "No messages yet. Tap someone in Circle to message them.";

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

async function shot(page: Page, name: string, width: number) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}-${width}.png`) });
}

const tab = (page: Page, name: string) => page.locator("nav.tabbar").getByRole("button", { name, exact: true });
const messagesButton = (page: Page, name = "Private messages") => page.getByRole("button", { name, exact: true });
const bubble = (page: Page, text: string) => page.locator(".chat-msg p", { hasText: text });

async function sendText(page: Page, text: string) {
  await page.locator("#chat-input").fill(text);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await bubble(page, text).waitFor();
}

/** Circle tab, a member's details, then the Message action: opens the conversation with them. */
async function messageFromCircle(page: Page, name: string, width: number, shots: boolean) {
  await tab(page, "Circle").click();
  await page.getByRole("button", { name: `Details for ${name}` }).click();
  const dialog = page.getByRole("dialog", { name });
  await dialog.waitFor();
  if (shots) await shot(page, "member-sheet", width);
  await dialog.getByRole("button", { name: "Message", exact: true }).click();
  await page.locator(".chat-head h1", { hasText: name }).waitFor();
}

async function openInbox(page: Page, buttonName = "Private messages", tabName = "Chat") {
  await tab(page, tabName).click();
  await messagesButton(page, buttonName).click();
  await page.locator(".dm-inbox").waitFor();
}

for (const [width, height, scheme] of [[320, 568, "dark"], [412, 915, "light"]] as const) {
  test(`Alice messages Bea from Circle, Bea reads and replies through Messages at ${width}px, ${scheme}`, { timeout: 150_000 }, async () => {
    const { alice, bea } = await seed();
    const a = await phone(alice.token, width, height, scheme);
    const b = await phone(bea.token, width, height, scheme);
    try {
      await messageFromCircle(a, "Bea", width, true);
      assert.equal(await a.getByRole("button", { name: "Choose a GIF" }).count(), 0, "no GIF button in a dm");
      assert.equal(await a.getByRole("button", { name: "Add a photo" }).count(), 0, "no photo button in a dm");
      assert.equal(await a.getByRole("button", { name: "Start a poll" }).count(), 0, "no poll button in a dm");
      assert.equal(await a.getByRole("button", { name: "Event details" }).count(), 0, "no event details in a dm");
      await sendText(a, "hi B");

      await tab(b, "Chat, 1 private message").waitFor({ timeout: 20_000 });
      await tab(b, "Chat, 1 private message").click();
      await messagesButton(b, "Private messages, 1 unread").waitFor();
      assert.equal(await b.locator(".chat-msgs .badge").innerText(), "1");
      await shot(b, "chat-header-badge", width);
      await messagesButton(b, "Private messages, 1 unread").click();
      const row = b.locator(".dm-row", { hasText: "Alice" });
      await row.waitFor();
      assert.equal(await row.locator(".dm-preview").innerText(), "hi B");
      assert.equal(await row.locator(".badge").innerText(), "1");
      await shot(b, "inbox", width);
      await row.click();
      await bubble(b, "hi B").waitFor();
      assert.equal(await b.locator(".chat-head h1").innerText(), "Alice");
      await shot(b, "conversation", width);
      await sendText(b, "hi A");

      await bubble(a, "hi A").waitFor({ timeout: 20_000 });
      await b.getByRole("button", { name: "Back", exact: true }).click();
      await b.locator(".dm-row", { hasText: "Alice" }).waitFor();
      assert.equal(await b.locator(".dm-row .badge").count(), 0, "reading cleared the inbox row");
      await b.getByRole("button", { name: "Back", exact: true }).click();
      await messagesButton(b).waitFor();
      assert.equal(await b.locator(".chat-msgs .badge").count(), 0, "reading cleared the header badge");
      await b.getByRole("button", { name: "Back", exact: true }).click();
      await tab(b, "Chat").waitFor();
    } finally {
      await a.context().close();
      await b.context().close();
    }
  });
}

test("an empty inbox says how to start, and nobody can message themselves", { timeout: 90_000 }, async () => {
  const { alice } = await seed();
  const page = await phone(alice.token, 320, 568, "dark");
  try {
    await openInbox(page);
    await page.getByText(EMPTY, { exact: true }).waitFor();
    await shot(page, "inbox-empty", 320);
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await tab(page, "Circle").waitFor({ state: "detached" });
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await tab(page, "Circle").click();
    await page.getByRole("button", { name: "Details for Alice" }).click();
    const dialog = page.getByRole("dialog", { name: "Alice" });
    await dialog.waitFor();
    assert.equal(await dialog.getByRole("button", { name: "Message", exact: true }).count(), 0, "no Message action for yourself");
  } finally {
    await page.context().close();
  }
});

test("the phone Back gesture closes the conversation, then the inbox, then the chat", { timeout: 90_000 }, async () => {
  const { alice, bea } = await seed();
  await hangry.call("POST", `/api/dms/${bea.user.id}/chat`, alice.token, { text: "hello Bea" });
  const page = await phone(bea.token, 360, 640, "dark");
  try {
    await openInbox(page, "Private messages, 1 unread", "Chat, 1 private message");
    await page.locator(".dm-row", { hasText: "Alice" }).click();
    await bubble(page, "hello Bea").waitFor();
    await page.goBack();
    await page.locator(".dm-inbox").waitFor();
    await page.locator(".dm-row", { hasText: "Alice" }).waitFor();
    await page.goBack();
    await messagesButton(page).waitFor();
    assert.equal(await page.locator(".dm-inbox").count(), 0, "the inbox is closed");
    await page.goBack();
    await tab(page, "Chat").waitFor();
    assert.equal(await page.locator(".chat-screen").count(), 0, "the chat is closed");
  } finally {
    await page.context().close();
  }
});

test("a dm push link opens the conversation", { timeout: 90_000 }, async () => {
  const { alice, bea } = await seed();
  await hangry.call("POST", `/api/dms/${bea.user.id}/chat`, alice.token, { text: "see you at 7" });
  const page = await phone(bea.token, 360, 640, "dark");
  try {
    await page.goto(`${hangry.baseUrl}/?chat=${encodeURIComponent(`dm:${alice.user.id}`)}`);
    await bubble(page, "see you at 7").waitFor();
    assert.equal(await page.locator(".chat-head h1").innerText(), "Alice");
  } finally {
    await page.context().close();
  }
});
