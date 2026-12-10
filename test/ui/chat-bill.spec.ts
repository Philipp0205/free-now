import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Page } from "playwright-core";
import { skipWhatsNew } from "./whats-new-seen.js";
import { SIZES, UA as CHROME_UA, startServer, testEmail, useHangry, waitForEventChat } from "./harness.js";
import { startFakeLlm, type FakeLlm } from "../fake-llm.js";
// Fake people, a fake receipt and a fake LLM gateway on 127.0.0.1 only. Screenshots go to test/ui/screenshots/bill-split (gitignored).
const shotsDir = path.resolve("test/ui/screenshots/bill-split");
const DESKTOP_UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36";

let llm: FakeLlm;
const env: Record<string, string> = {};
test.beforeAll(async () => {
  llm = await startFakeLlm({
    content: JSON.stringify({
      items: [
        { name: "Pizza", qty: 1, amountCents: 1200 },
        { name: "Pasta", qty: 1, amountCents: 1000 },
        { name: "Wine", qty: 1, amountCents: 2000 },
      ],
      subtotalCents: 4200,
      tipCents: 200,
      totalCents: 4400,
      currency: "EUR",
    }),
  });
  env.BILL_LLM_BASE = llm.base;
  env.BILL_LLM_KEY = "test-key";
});
test.afterAll(async () => { await llm?.close(); });
const hangry = useHangry({ tz: "UTC", env });

type Layout = { name: string; width: number; height: number; touch: boolean };
const LAYOUTS: Layout[] = [
  { name: "390", width: 390, height: 844, touch: true },
  { name: String(SIZES[0][0]), width: SIZES[0][0], height: SIZES[0][1], touch: true },
  { name: "desktop", width: 1280, height: 800, touch: false },
];

type Person = { token: string; user: { id: string; name: string } };

async function seed(call: (method: string, path: string, token?: string, body?: unknown) => Promise<any>) {
  const alex: Person = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Alex" });
  const circle = await call("POST", "/api/circles", alex.token, { name: "Testers" });
  const join = (name: string): Promise<Person> => call("POST", "/api/auth/start", undefined, { email: testEmail(), name, code: circle.circle.inviteCode });
  const ada = await join("Ada");
  const nia = await join("Nia");
  const social = (await call("POST", "/api/socials", alex.token, { note: "Dinner" })).social;
  for (const guest of [ada, nia]) await call("POST", `/api/socials/${social.id}/reply`, guest.token, { reply: "in" });
  return { alex, ada, nia, social };
}

for (const layout of LAYOUTS) {
  test(`post a bill split evenly by hand at ${layout.name}`, { timeout: 150_000 }, async () => {
    const { alex, ada, social } = await seed(hangry.call);
    fs.mkdirSync(shotsDir, { recursive: true });
    const shot = (page: Page, name: string) => page.screenshot({ path: path.join(shotsDir, `${name}-${layout.name}.png`) });
    const page = await openEventChat(hangry.baseUrl, alex.token, social.id, layout);
    try {
      await page.getByRole("button", { name: "Split bill", exact: true }).click();
      const sheet = page.getByRole("dialog", { name: "Split bill" });
      await sheet.waitFor();
      await shot(page, "start");
      await sheet.getByRole("button", { name: "Enter by hand", exact: true }).click();
      const post = sheet.getByRole("button", { name: "Post bill", exact: true });
      assert.ok(await post.isDisabled(), "an empty bill cannot be posted");
      await sheet.getByRole("textbox", { name: "Item 1 name", exact: true }).fill("Ramen");
      await sheet.getByRole("textbox", { name: "Item 1 amount", exact: true }).fill("12,50");
      await sheet.getByRole("button", { name: "Add item", exact: true }).click();
      await sheet.getByRole("textbox", { name: "Item 2 name", exact: true }).fill("Tacos");
      await sheet.getByRole("textbox", { name: "Item 2 amount", exact: true }).fill("27.00");
      await sheet.getByLabel("Tip", { exact: true }).fill("2");
      await sheet.getByText("€41.50").waitFor();
      await sheet.getByRole("checkbox", { name: "Nia", exact: true }).uncheck();
      assert.ok(await post.isEnabled());
      const box = await sheet.boundingBox();
      assert.ok(box && box.y >= 0 && box.y + box.height <= page.viewportSize()!.height + 1, "the sheet fits the screen");
      await shot(page, "review");
      await post.click();
      await sheet.waitFor({ state: "detached" });
      const bill = page.locator(".chat-bill");
      await bill.waitFor();
      assert.equal((await bill.locator(".chat-bill-title").textContent())?.trim(), "Bill · €41.50");
      const rows = await bill.locator(".chat-bill-shares .chat-bill-row").allTextContents();
      assert.equal(rows.length, 2);
      assert.ok(rows[0].includes("Alex") && rows[0].includes("€20.75"), rows[0]);
      assert.ok(rows[1].includes("Ada") && rows[1].includes("€20.75"), rows[1]);
      await shot(page, "even-posted");
      // Ada sees what she owes; Nia was left out.
      const seen = await hangry.call("GET", `/api/socials/${social.id}/chat`, ada.token);
      const line = seen.chat.messages.find((message: any) => message.bill);
      assert.deepEqual(line.bill.mine, { cents: 2075, paid: false });
    } finally {
      await page.context().close();
    }
  });
}

for (const layout of LAYOUTS.filter((item) => item.name !== "320")) {
  test(`scan a bill, assign items, owe line with Pay, mark paid at ${layout.name}`, { timeout: 180_000 }, async () => {
    const { alex, ada, nia, social } = await seed(hangry.call);
    await hangry.call("PATCH", "/api/me", alex.token, { paymentUrl: "https://paypal.me/AlexPays", weroEmail: "alex.wero@example.test" });
    fs.mkdirSync(shotsDir, { recursive: true });
    const shot = (page: Page, name: string) => page.screenshot({ path: path.join(shotsDir, `${name}-${layout.name}.png`) });
    const alexPage = await openEventChat(hangry.baseUrl, alex.token, social.id, layout);
    try {
      await scanReceipt(alexPage, shot);
      const bill = alexPage.locator(".chat-bill");
      assert.equal((await bill.locator(".chat-bill-title").textContent())?.trim(), "Bill · €44.00");
      const pizza = bill.getByRole("button", { name: "Pizza €12.00", exact: true });
      assert.equal(await pizza.getAttribute("aria-pressed"), "false");
      await pizza.click();
      await bill.locator(".chat-bill-who", { hasText: "Alex" }).waitFor();
      assert.equal(await pizza.getAttribute("aria-pressed"), "true");
      assert.ok(await bill.getByText("Not assigned yet: €31.43").isVisible());
      assert.equal(llm.calls.length > 0, true);

      // Ada claims two items in her own phone; Nia shares the wine through the API.
      const adaPage = await openEventChat(hangry.baseUrl, ada.token, social.id, layout);
      try {
        const adaBill = adaPage.locator(".chat-bill");
        await adaBill.getByRole("button", { name: "Pasta €10.00", exact: true }).click();
        await adaBill.getByRole("button", { name: "Pasta €10.00", exact: true }).and(adaPage.locator("[aria-pressed=true]")).waitFor();
        await adaBill.getByRole("button", { name: "Wine €20.00", exact: true }).click();
        await adaBill.getByRole("button", { name: "Wine €20.00", exact: true }).and(adaPage.locator("[aria-pressed=true]")).waitFor();
        const id = await adaBill.locator("xpath=ancestor::*[@data-id][1]").getAttribute("data-id");
        await hangry.call("POST", `/api/messages/${id}/bill-claim`, nia.token, { item: 2 });

        // No reload: the 3 s refresh repaints Nia's claim and Ada's new share.
        await adaBill.getByText("You owe Alex €20.95", { exact: true }).waitFor({ timeout: 15_000 });
        assert.equal((await adaBill.locator(".chat-bill-who").nth(2).textContent())?.trim(), "Ada, Nia");
        await adaBill.getByRole("link", { name: "Pay €20.95 with PayPal", exact: true }).waitFor();
        assert.equal(await adaBill.getByRole("link", { name: "Pay €20.95 with PayPal", exact: true }).getAttribute("href"), "https://www.paypal.me/AlexPays/20.95EUR");
        await adaBill.getByText("alex.wero@example.test").waitFor();
        await shot(adaPage, "ada-owes");

        // Alex reloads: everyone's totals, then marks Ada paid.
        await alexPage.goto(`${hangry.baseUrl}/?chat=social:${social.id}`);
        await dismissLater(alexPage);
        await alexPage.locator(".chat-bill").waitFor();
        const text = await bill.locator(".chat-bill-shares").textContent();
        assert.ok(text?.includes("€12.57") && text.includes("€20.95") && text.includes("€10.48"), text ?? "");
        assert.equal(await bill.getByText("Not assigned yet").count(), 0);
        const paid = bill.getByRole("button", { name: "Mark paid: Ada", exact: true });
        assert.equal(await paid.getAttribute("aria-pressed"), "false");
        await shot(alexPage, "alex-totals");
        await paid.click();
        await bill.locator("[aria-pressed=true][aria-label='Mark paid: Ada']").waitFor();
        await bill.getByText("Still owed to you: €10.48").waitFor();

        await adaPage.goto(`${hangry.baseUrl}/?chat=social:${social.id}`);
        await dismissLater(adaPage);
        await adaBill.getByText("You owe Alex €20.95", { exact: true }).waitFor();
        await adaBill.locator(".chat-bill-state", { hasText: "Paid" }).first().waitFor();
        assert.equal(await adaBill.getByRole("link", { name: "Pay €20.95 with PayPal", exact: true }).count(), 0);
        await shot(adaPage, "ada-paid");
      } finally {
        await adaPage.context().close();
      }
    } finally {
      await alexPage.context().close();
    }
  });
}

test("the circle chat has no split bill button and without BILL_LLM the scan option is hidden", async () => {
  const off = await startServer({ tz: "UTC" });
  try {
    const { alex, social } = await seed((method, pathname, token, body) => callOn(off.baseUrl, method, pathname, token, body));
    const layout = LAYOUTS[0];
    const page = await openEventChat(off.baseUrl, alex.token, social.id, layout);
    try {
      await page.getByRole("button", { name: "Split bill", exact: true }).click();
      const sheet = page.getByRole("dialog", { name: "Split bill" });
      await sheet.waitFor();
      await sheet.getByRole("button", { name: "Enter by hand", exact: true }).waitFor();
      assert.equal(await sheet.getByRole("button", { name: "Take or choose a photo", exact: true }).count(), 0);
      assert.equal(await page.locator("#bill-photo-file").count(), 0);
      fs.mkdirSync(shotsDir, { recursive: true });
      await page.screenshot({ path: path.join(shotsDir, "scan-off-390.png") });
    } finally {
      await page.context().close();
    }
    const context = await hangry.browser.newContext({ viewport: { width: layout.width, height: layout.height }, userAgent: CHROME_UA });
    await skipWhatsNew(context);
    await context.addInitScript((value) => localStorage.setItem("fn_token", value), alex.token);
    const circle = await context.newPage();
    try {
      await circle.goto(`${off.baseUrl}/?chat=circle`);
      await circle.locator("#chat-input").waitFor();
      assert.equal(await circle.getByRole("button", { name: "Split bill", exact: true }).count(), 0);
    } finally {
      await context.close();
    }
  } finally {
    await off.close();
  }
});

/** The JSON API on another app (the one without BILL_LLM). Throws on a non-OK status. */
async function callOn(baseUrl: string, method: string, pathname: string, token?: string, body?: unknown): Promise<any> {
  const response = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${method} ${pathname} -> ${response.status} ${text}`);
  return text ? JSON.parse(text) : null;
}

/** Picks a photo, waits for the fake scan, checks the review lines, switches to Assign items and posts. */
async function scanReceipt(page: Page, shot: (page: Page, name: string) => Promise<unknown>) {
  await page.getByRole("button", { name: "Split bill", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Split bill" });
  await sheet.waitFor();
  await sheet.getByRole("button", { name: "Take or choose a photo", exact: true }).waitFor();
  const accept = await page.locator("#bill-photo-file").getAttribute("accept");
  assert.equal(accept, "image/jpeg,image/png,image/webp");
  const jpeg = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 60;
    canvas.height = 40;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#ddd";
    ctx.fillRect(0, 0, 60, 40);
    return canvas.toDataURL("image/jpeg", 0.8).split(",")[1];
  });
  await page.locator("#bill-photo-file").setInputFiles({ name: "receipt.jpg", mimeType: "image/jpeg", buffer: Buffer.from(jpeg, "base64") });
  await sheet.getByRole("textbox", { name: "Item 3 name", exact: true }).waitFor();
  assert.equal(await sheet.getByRole("textbox", { name: "Item 1 name", exact: true }).inputValue(), "Pizza");
  assert.equal(await sheet.getByRole("textbox", { name: "Item 3 amount", exact: true }).inputValue(), "20.00");
  assert.equal(await sheet.getByLabel("Tip", { exact: true }).inputValue(), "2.00");
  await sheet.getByText("€44.00").waitFor();
  await sheet.getByRole("button", { name: "Assign items", exact: true }).click();
  assert.equal(await sheet.getByRole("button", { name: "Assign items", exact: true }).getAttribute("aria-pressed"), "true");
  await shot(page, "scanned-review");
  await sheet.getByRole("button", { name: "Post bill", exact: true }).click();
  await sheet.waitFor({ state: "detached" });
  await page.locator(".chat-bill").waitFor();
  await shot(page, "assign-posted");
}

async function openEventChat(baseUrl: string, token: string, socialId: string, layout: Layout): Promise<Page> {
  const context = await hangry.browser.newContext({
    viewport: { width: layout.width, height: layout.height },
    isMobile: layout.touch,
    hasTouch: layout.touch,
    userAgent: layout.touch ? CHROME_UA : DESKTOP_UA,
    colorScheme: layout.touch ? "dark" : "light",
  });
  await skipWhatsNew(context);
  await context.addInitScript((value) => localStorage.setItem("fn_token", value), token);
  const page = await context.newPage();
  await page.goto(`${baseUrl}/?chat=social:${socialId}`);
  await dismissLater(page);
  await waitForEventChat(page, "Dinner");
  return page;
}

/** The install prompt sheet can cover the chat on a cold start; close it with Not now. */
async function dismissLater(page: Page) {
  const later = page.locator(".sheet button.btn.ghost", { hasText: "Not now" });
  if (await later.waitFor({ timeout: 1500 }).then(() => true).catch(() => false)) await later.click();
}
