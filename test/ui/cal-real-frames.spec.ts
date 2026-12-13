import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import { skipWhatsNew } from "./whats-new-seen.js";
import { UA, useHangry } from "./harness.js";
import { testEmail } from "../http.js";

// Tue 10 Nov 2026, 12:00 in Berlin.
const NOW = Date.parse("2026-11-10T11:00:00Z");
const SHOT_DIR = path.resolve("test/ui/screenshots/cal-real-frames");
const DAY = "2026-11-21";
const GUESTS = ["Cem", "Ida", "Jo", "Kai"];

const hangry = useHangry({ tz: "Europe/Berlin", now: () => NOW });

test("calendar: every face is ringed in that person's own colour", { timeout: 120_000 }, async () => {
  hangry.confirmEmails();
  const dana = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Dana" });
  const circle = (await hangry.call("POST", "/api/circles", dana.token, { name: "Uni friends" })).circle;
  const plan = (await hangry.call("POST", `/api/plans?circle=${circle.id}`, dana.token, { note: "Dana's birthday", time: "20:00", date: DAY })).plan;
  for (const name of GUESTS) {
    const guest = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name, code: circle.inviteCode });
    await hangry.call("POST", `/api/plans/${plan.id}/reply?circle=${circle.id}`, guest.token, { reply: "coming" });
  }

  const context = await hangry.browser.newContext({ viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true, userAgent: UA });
  await skipWhatsNew(context);
  await context.route(/arcgisonline|tile\.openstreetmap|basemaps\.cartocdn|protomaps|\.pmtiles/, (route) => route.fulfill({ status: 204, body: "" }));
  const page = await context.newPage();
  try {
    await page.clock.setFixedTime(NOW);
    await page.goto(`${hangry.baseUrl}/robots.txt`);
    await page.evaluate(({ value, id }) => {
      localStorage.clear();
      localStorage.setItem("fn_token", value);
      localStorage.setItem("fn_circle", id);
      localStorage.setItem("fn_installed", "1");
      localStorage.setItem("fn_install_later", String(Date.now()));
    }, { value: dana.token, id: circle.id });
    await page.goto(hangry.baseUrl);
    await page.locator(".tabbar").getByRole("button", { name: "Events", exact: true }).click();
    await page.locator(".cal-grid .cal-crowd").first().waitFor({ timeout: 10_000 });
    const cell = page.locator(`.cal-cell[data-day="${DAY}"]`);
    await cell.click();
    const rowCrowd = page.locator(".cal-row-crowd").first();
    await rowCrowd.waitFor({ timeout: 10_000 });

    for (const crowd of [cell.locator(".cal-crowd"), rowCrowd]) {
      const faces = await crowd.locator(".cal-face:not(.cal-face-more)").evaluateAll((nodes) => nodes.map((node) => {
        const style = getComputedStyle(node);
        return { border: style.borderTopColor, own: style.backgroundColor };
      }));
      assert.ok(faces.length >= 2, "several faces");
      for (const face of faces) assert.equal(face.border, face.own, "ring is the person's own colour");
      assert.equal(new Set(faces.map((face) => face.border)).size, faces.length, "different people, different rings");
    }
    fs.mkdirSync(SHOT_DIR, { recursive: true });
    await page.screenshot({ path: path.join(SHOT_DIR, "calendar-360.png"), animations: "disabled" });
  } finally {
    await context.close();
  }
});
