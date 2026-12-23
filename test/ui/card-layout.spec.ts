import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import type { Locator, Page } from "playwright-core";
import { dismissPaymentReminder, testEmail, UA, useHangry } from "./harness.js";
import { skipWhatsNew } from "./whats-new-seen.js";

const hangry = useHangry({ tz: "UTC" });
const shots = path.resolve("test/ui/screenshots/card-layout");
const title = "A wonderfully long gathering with more words than fit beside any menu button";
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAACgAAAAYCAIAAAAH5iiXAAAAK0lEQVR4nGO8V+PFMBCAaUBsHbV41OJRi0ctHrV41OJRi0ctHrV41GKaAAC2YQHUqmvNgQAAAABJRU5ErkJggg==", "base64");
const day = (offset: number) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);

async function seed() {
  const host = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Hana" });
  const circle = (await hangry.call("POST", "/api/circles", host.token, { name: "Friends" })).circle;
  const other = (await hangry.call("POST", "/api/circles", host.token, { name: "Climbing" })).circle;
  const guest = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Bea", code: circle.inviteCode });
  hangry.confirmEmails();
  const plan = (await hangry.call("POST", `/api/plans?circle=${circle.id}`, host.token, {
    note: title, date: day(2), time: "19:00", description: "Bring some tasty snacks.",
    place: "The garden", lat: 52.5, lng: 13.4, category: "food",
  })).plan;
  await hangry.call("PATCH", `/api/plans/${plan.id}?circle=${circle.id}`, host.token, { circleIds: [circle.id, other.id], price: "12.50" });
  await hangry.call("POST", `/api/plans/${plan.id}/reply?circle=${circle.id}`, guest.token, { reply: "in" });
  await hangry.call("POST", `/api/plans/${plan.id}/proposals?circle=${circle.id}`, guest.token, { date: day(3), note: "Another day" });
  const social = (await hangry.call("POST", `/api/socials?circle=${circle.id}`, host.token, {
    note: title, place: "The garden", lat: 52.5, lng: 13.4, invitees: [guest.user.id],
  })).social;
  await hangry.call("PATCH", `/api/socials/${social.id}?circle=${circle.id}`, host.token, { price: "12.50" });
  await hangry.call("POST", `/api/socials/${social.id}/reply?circle=${circle.id}`, guest.token, { reply: "in" });
  for (const [kind, id] of [["plans", plan.id], ["socials", social.id]]) {
    const response = await fetch(`${hangry.baseUrl}/api/${kind}/${id}/photo?circle=${circle.id}`, {
      method: "PUT", headers: { authorization: `Bearer ${host.token}`, "content-type": "image/png" }, body: png,
    });
    assert.equal(response.status, 200);
  }
  return { host, guest, circle, plan, social };
}

async function open(token: string, circle: string, width: number, height: number, colorScheme: "light" | "dark") {
  const context = await hangry.browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, userAgent: UA, colorScheme });
  await skipWhatsNew(context);
  await context.addInitScript(([auth, selected]) => {
    localStorage.setItem("fn_token", auth);
    localStorage.setItem("fn_circle", selected);
    localStorage.setItem("fn_installed", "1");
    localStorage.setItem("fn_install_later", String(Date.now()));
  }, [token, circle]);
  const page = await context.newPage();
  await page.goto(hangry.baseUrl);
  const later = page.locator(".sheet button.btn.ghost", { hasText: "Not now" });
  if (await later.waitFor({ timeout: 1500 }).then(() => true).catch(() => false)) await later.click();
  await dismissPaymentReminder(page);
  return page;
}

async function checkOrder(card: Locator, plan: boolean) {
  const selectors = [".card-header", "h3", ".card-meta", ...(plan ? [".plan-desc"] : []), ".place-line", ".event-photo", ".chat-row", ".in-toggle"];
  const boxes = await Promise.all(selectors.map(async (selector) => {
    const box = await card.locator(selector).boundingBox();
    assert.ok(box, `${selector} is visible`);
    return box;
  }));
  for (let i = 1; i < boxes.length; i++) {
    assert.ok(boxes[i]!.y >= boxes[i - 1]!.y + boxes[i - 1]!.height - 1, `${selectors[i]} follows ${selectors[i - 1]}`);
  }
  const menu = await card.locator(".card-more").boundingBox();
  const heading = await card.locator("h3").boundingBox();
  assert.ok(menu && heading);
  assert.ok(menu.y + menu.height <= heading.y || heading.y + heading.height <= menu.y || menu.x + menu.width <= heading.x || heading.x + heading.width <= menu.x);
  assert.ok(menu.width >= 44 && menu.height >= 44);
  assert.equal(await card.locator(".card-header .avatars").count(), 1);
  assert.ok(await card.locator(".card-header .avatars .avatar").count() > 1, "joined people stay in the avatar stack");
  assert.equal(await card.locator(".who-row").count(), 0, "joined people have no duplicate names line");
  assert.equal(await card.locator(".card-header .card-more").count(), 1);
  assert.equal(await card.locator(".plan-circles, .circle-counts, .card-price, .proposal-block").count(), 0);
  assert.equal(await card.getByText("1 new date proposed").count(), 0);
}

async function checkDetails(page: Page, card: Locator, plan: boolean) {
  await card.getByRole("button", { name: "Show people joining" }).click();
  const sheet = page.getByRole("dialog", { name: "People joining" });
  await sheet.locator(".detail-price", { hasText: "€12.50 per person" }).waitFor();
  if (plan) {
    await sheet.locator(".plan-circles").waitFor();
    await sheet.locator(".circle-counts").waitFor();
    await sheet.getByText("Proposed dates").waitFor();
    await sheet.getByText("Another day").waitFor();
  } else {
    await sheet.locator(".private-with.detail-private").waitFor();
  }
  await sheet.locator(".sheet-close").click();
  await sheet.waitFor({ state: "detached" });
  await page.waitForTimeout(700);
}

test("long plan and social cards keep their order and details for hosts and guests", { timeout: 240_000 }, async () => {
  const { host, guest, circle, plan, social } = await seed();
  fs.mkdirSync(shots, { recursive: true });
  for (const [width, height] of [[360, 640], [390, 844]]) {
    for (const scheme of ["light", "dark"] as const) {
      for (const [role, person] of [["host", host], ["guest", guest]] as const) {
        const page = await open(person.token, circle.id, width!, height!, scheme);
        try {
          for (const [kind, event] of [["plan", plan], ["social", social]] as const) {
            const card = page.locator(`.card-${kind === "plan" ? "plan" : "now"}[data-${kind}="${event.id}"]`);
            await card.waitFor();
            await checkOrder(card, kind === "plan");
            await card.locator(".event-photo").scrollIntoViewIfNeeded();
            await page.waitForFunction((selector) => {
              const image = document.querySelector<HTMLImageElement>(selector);
              return image?.complete && image.naturalWidth > 0;
            }, `[data-${kind}="${event.id}"] .event-photo img`);
            if (kind === "social") await card.locator(".card-meta .private-badge", { hasText: "Private" }).waitFor();
            else await card.locator(".card-meta .category-chip").waitFor();
            await card.screenshot({
              path: path.join(shots, `${kind}-${width}-${scheme}-${role}.png`),
              style: ".tabbar, .ak-navbar { visibility: hidden !important; }",
            });
            await card.locator(".card-more").click();
            await page.getByRole("menu").waitFor();
            await page.keyboard.press("Escape");
            await page.getByRole("menu").waitFor({ state: "detached" });
            await checkDetails(page, card, kind === "plan");
          }
        } finally {
          await page.context().close();
        }
      }
    }
  }
});
