import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import type { BrowserContext, Page } from "playwright-core";
import { skipWhatsNew } from "./whats-new-seen.js";
import { UA as CHROME_UA, useHangry } from "./harness.js";
import { testEmail } from "../http.js";

const SHOT_DIR = path.resolve(process.env.HANG_SHOT_DIR || "test/ui/screenshots/host-transfer/");
const TZ = "Europe/Berlin";
const hangry = useHangry({ tz: TZ });
let seq = 0;

async function call(method: string, pathname: string, token?: string, body?: unknown) {
  const response = await fetch(`${hangry.baseUrl}${pathname}`, {
    method,
    headers: {
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${method} ${pathname} -> ${response.status} ${text}`);
  return text ? JSON.parse(text) : null;
}

async function user(name: string) {
  seq += 1;
  const auth = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: `${name}${seq}` });
  if (name === "Alex") {
    const circle = await call("POST", "/api/circles", auth.token, { name: `Host transfer ${seq}` });
    return { token: auth.token as string, id: auth.user.id as string, circleId: circle.circle.id as string, code: circle.circle.inviteCode as string };
  }
  return { token: auth.token as string, id: auth.user.id as string, circleId: "", code: "" };
}

async function phone(who: { token: string; circleId: string }): Promise<{ context: BrowserContext; page: Page }> {
  const context = await hangry.browser.newContext({
    viewport: { width: 360, height: 640 },
    isMobile: true,
    hasTouch: true,
    userAgent: CHROME_UA,
    timezoneId: TZ,
  });
  await skipWhatsNew(context);
  await context.addInitScript(([token, circle]) => {
    localStorage.setItem("fn_install_later", String(Date.now()));
    localStorage.setItem("fn_token", token);
    localStorage.setItem("fn_circle", circle);
  }, [who.token, who.circleId]);
  return { context, page: await context.newPage() };
}

async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

test("host transfer and host requests work through cards and Alerts", { timeout: 90_000 }, async () => {
  const host = await user("Alex");
  const memberName = `Veit${++seq}`;
  const member = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: memberName, code: host.code });
  const memberPerson = { token: member.token as string, id: member.user.id as string, circleId: host.circleId };

  const social = await call("POST", "/api/socials", host.token, { note: "Coffee" });
  await call("POST", `/api/socials/${social.social.id}/join`, member.token, {});

  let hostPhone: Awaited<ReturnType<typeof phone>> | undefined;
  let memberPhone: Awaited<ReturnType<typeof phone>> | undefined;
  try {
    hostPhone = await phone(host);
    await hostPhone.page.goto(hangry.baseUrl);
    await hostPhone.page.getByRole("button", { name: "More for Coffee" }).click();
    await hostPhone.page.getByRole("menuitem", { name: "Make someone else host" }).click();
    const picker = hostPhone.page.getByRole("dialog", { name: "Make someone else host" });
    await expect(picker).toBeVisible();
    assert.equal(await picker.getByRole("button", { name: "Cancel", exact: true }).count(), 1);
    await picker.getByRole("button", { name: memberName, exact: true }).click();

    const coffeeCard = hostPhone.page.locator(`[data-social="${social.social.id}"]`);
    await expect(coffeeCard.locator(".card-meta > p")).toContainText(memberName);
    await expect(coffeeCard.locator(".card-header .avatars .avatar")).toHaveCount(2);
    await shot(hostPhone.page, "social-host-transferred");

    const plan = await call("POST", "/api/plans", host.token, { note: "Pizza", date: "2027-01-10", time: "19:30" });
    await call("POST", `/api/plans/${plan.plan.id}/join`, member.token, {});
    memberPhone = await phone(memberPerson);
    await memberPhone.page.goto(hangry.baseUrl);
    await memberPhone.page.getByRole("button", { name: "More for Pizza" }).click();
    await memberPhone.page.getByRole("menuitem", { name: "Ask to host", exact: true }).click();
    await memberPhone.page.getByRole("button", { name: "More for Pizza" }).click();
    await expect(memberPhone.page.getByRole("menuitem", { name: "Cancel host request", exact: true })).toBeVisible();

    await hostPhone.page.goto(hangry.baseUrl);
    await hostPhone.page.getByRole("button", { name: /^Alerts/ }).click();
    const pizzaRequest = hostPhone.page.locator(".alert-row").filter({ hasText: `${memberName} asked to host Pizza` });
    await expect(pizzaRequest.getByRole("button", { name: "Accept", exact: true })).toBeVisible();
    await expect(pizzaRequest.getByRole("button", { name: "Decline", exact: true })).toBeVisible();
    await pizzaRequest.getByRole("button", { name: "Accept", exact: true }).click();
    await shot(hostPhone.page, "host-request-accepted");

    await memberPhone.page.goto(hangry.baseUrl);
    const pizzaCard = memberPhone.page.locator(`[data-plan="${plan.plan.id}"]`);
    await expect(pizzaCard.locator(".card-meta > p")).toContainText(memberName);
    await memberPhone.page.getByRole("button", { name: "More for Pizza" }).click();
    await expect(memberPhone.page.getByRole("menuitem", { name: "Make someone else host", exact: true })).toBeVisible();
    await shot(memberPhone.page, "member-now-host");

    const socialToDecline = await call("POST", "/api/socials", host.token, { note: "Park" });
    await call("POST", `/api/socials/${socialToDecline.social.id}/join`, member.token, {});
    await memberPhone.page.goto(hangry.baseUrl);
    await memberPhone.page.getByRole("button", { name: "More for Park" }).click();
    await memberPhone.page.getByRole("menuitem", { name: "Ask to host", exact: true }).click();

    await hostPhone.page.goto(hangry.baseUrl);
    await hostPhone.page.getByRole("button", { name: /^Alerts/ }).click();
    const parkRequest = hostPhone.page.locator(".alert-row").filter({ hasText: `${memberName} asked to host Park` });
    await expect(parkRequest.getByRole("button", { name: "Accept", exact: true })).toBeVisible();
    await expect(parkRequest.getByRole("button", { name: "Decline", exact: true })).toBeVisible();
    await parkRequest.getByRole("button", { name: "Decline", exact: true }).click();

    await memberPhone.page.goto(hangry.baseUrl);
    await memberPhone.page.getByRole("button", { name: "More for Park" }).click();
    await expect(memberPhone.page.getByRole("menuitem", { name: "Ask to host", exact: true })).toBeVisible();
    assert.equal(await memberPhone.page.getByRole("menuitem", { name: "Cancel host request", exact: true }).count(), 0);
    await shot(memberPhone.page, "host-request-declined");
  } finally {
    await hostPhone?.context.close();
    await memberPhone?.context.close();
  }
});
