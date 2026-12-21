import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import { UA, openYouSection, useHangry, testEmail } from "./harness.js";
import { skipWhatsNew } from "./whats-new-seen.js";
import { openChipField, openPlanSheet, submitPlan } from "./plan-sheet.js";

const hangry = useHangry();
const SHOT_DIR = path.resolve("test/ui/screenshots/home-address");
const ADDRESS = "4 Sample Street, Berlin";
const GEOCODED = { name: "Sample Street", address: "Berlin", lat: 52.52, lng: 13.405, distanceM: null };

async function phone(token: string) {
  const context = await hangry.browser.newContext({
    viewport: { width: 360, height: 740 },
    isMobile: true,
    hasTouch: true,
    userAgent: UA,
  });
  await skipWhatsNew(context);
  await context.addInitScript((value) => {
    localStorage.setItem("fn_token", value);
    localStorage.setItem("fn_installed", "1");
    localStorage.setItem("fn_install_later", String(Date.now()));
  }, token);
  const page = await context.newPage();
  await page.goto(hangry.baseUrl);
  await page.locator("nav.tabbar").waitFor();
  const later = page.locator(".sheet button.btn.ghost", { hasText: "Not now" });
  if (await later.waitFor({ timeout: 1500 }).then(() => true).catch(() => false)) await later.click();
  return { context, page };
}

test("save, use, and remove a private home address", { timeout: 90_000 }, async () => {
  const owner = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Avery" });
  const circle = (await hangry.call("POST", "/api/circles", owner.token, { name: "Friends" })).circle;
  const friend = await hangry.call("POST", "/api/auth/start", undefined, {
    email: testEmail(),
    name: "Riley",
    code: circle.inviteCode,
  });
  const own = await phone(owner.token);
  let theirs: Awaited<ReturnType<typeof phone>> | undefined;
  try {
    await openYouSection(own.page, "Profile");
    const address = own.page.locator("#home-address");
    assert.equal(await address.inputValue(), "", "the address is opt-in");
    await address.fill(ADDRESS);
    await own.page.getByRole("button", { name: "Save home address" }).click();
    await own.page.getByRole("status").getByText("Home address saved").waitFor();
    assert.equal(await own.page.locator("#home-address").inputValue(), ADDRESS);
    fs.mkdirSync(SHOT_DIR, { recursive: true });
    await own.page.screenshot({ path: path.join(SHOT_DIR, "profile-saved.png") });

    theirs = await phone(friend.token);
    const geocodedQueries: string[] = [];
    await theirs.page.route(/\/api\/geocode\?/, (route) => {
      const query = new URL(route.request().url()).searchParams.get("q");
      if (query) geocodedQueries.push(query);
      return route.fulfill({ json: { results: query === ADDRESS ? [GEOCODED] : [] } });
    });
    await openPlanSheet(theirs.page);
    await openChipField(theirs.page, "place");
    await theirs.page.locator("#where-query").fill("Avery");
    const suggestion = theirs.page.locator(".where-hit").filter({ hasText: "Avery's place" });
    await suggestion.waitFor();
    assert.equal(geocodedQueries.includes("Avery"), false, "member names stay in the app");
    assert.ok((await suggestion.innerText()).includes(ADDRESS), "the address is shown to a circle mate");
    await theirs.page.screenshot({ path: path.join(SHOT_DIR, "location-suggestion.png") });
    await suggestion.click();
    assert.ok(geocodedQueries.includes(ADDRESS), "the saved address uses the existing geocoder");
    await theirs.page.locator("#where-query").waitFor();
    assert.equal(await theirs.page.locator("#where-query").inputValue(), "Avery's place");
    await submitPlan(theirs.page, "Dinner at Avery's");
    const { plans } = await hangry.call("GET", "/api/plans", friend.token);
    assert.equal(plans[0].place, "Avery's place");
    assert.equal(plans[0].location.lat, GEOCODED.lat);
    assert.equal(plans[0].location.lng, GEOCODED.lng);

    await own.page.getByRole("button", { name: "Remove home address" }).click();
    await own.page.getByRole("status").getByText("Home address removed").waitFor();
    assert.equal(await own.page.locator("#home-address").inputValue(), "");
    assert.equal((await hangry.call("GET", "/api/me", owner.token)).user.homeAddress, null);
  } finally {
    await own.context.close();
    await theirs?.context.close();
  }
});
