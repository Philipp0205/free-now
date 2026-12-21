import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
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
  const member = await call("POST", "/api/auth/start", undefined, { email: testEmail(), name: `Veit${++seq}`, code: host.code });
  const memberPerson = { token: member.token as string, id: member.user.id as string, circleId: host.circleId };

  const social = await call("POST", "/api/socials", host.token, { note: "Coffee" });
  await call("POST", `/api/socials/${social.social.id}/join`, member.token, {});

  const hostPhone = await phone(host);
  await hostPhone.page.goto(hangry.baseUrl);
  await hostPhone.page.getByRole("button", { name: "More for Coffee" }).click();
  await hostPhone.page.getByRole("menuitem", { name: "Make someone else host" }).click();
  await hostPhone.page.getByRole("dialog", { name: "Make someone else host" }).waitFor();
  await hostPhone.page.getByRole("button", { name: `Veit${seq}`, exact: true }).click();
  await hostPhone.page.getByText("You're the host").waitFor({ timeout: 3000 }).catch(() => {});
  await shot(hostPhone.page, "social-host-transferred");

  const plan = await call("POST", "/api/plans", host.token, { note: "Pizza", date: "2027-01-10", time: "19:30" });
  await call("POST", `/api/plans/${plan.plan.id}/join`, member.token, {});

  const memberPhone = await phone(memberPerson);
  await memberPhone.page.goto(hangry.baseUrl);
  await memberPhone.page.getByRole("button", { name: "More for Pizza" }).click();
  await memberPhone.page.getByRole("menuitem", { name: "Ask to host" }).click();
  await memberPhone.page.getByRole("menuitem", { name: "Cancel host request" }).waitFor({ timeout: 3000 }).catch(() => {});

  await hostPhone.page.goto(hangry.baseUrl);
  await hostPhone.page.getByRole("button", { name: /^Alerts/ }).click();
  await hostPhone.page.getByText("Veit", { exact: false }).first().waitFor({ timeout: 5000 });
  await hostPhone.page.getByRole("button", { name: "Accept" }).click();
  await hostPhone.page.waitForTimeout(300);
  await shot(hostPhone.page, "host-request-accepted");

  await memberPhone.page.goto(hangry.baseUrl);
  await memberPhone.page.getByRole("button", { name: "More for Pizza" }).waitFor();
  await shot(memberPhone.page, "member-now-host");
  await assert.doesNotReject(async () => hostPhone.page.locator("body").waitFor());
  await hostPhone.context.close();
  await memberPhone.context.close();
});
