import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { testEmail, UA, useHangry } from "./harness.js";
import { skipWhatsNew } from "./whats-new-seen.js";

const hangry = useHangry({ tz: "UTC" });
const shots = path.resolve("test/ui/screenshots/people-sheet");
const longDescription = "Meet at the side door and bring a jacket. ".repeat(5);

for (const kind of ["plan", "social"] as const) {
  test(`${kind} avatar stack and card tap open the People joining sheet, and a long description expands on the card`, async () => {
    const host = await hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name: "Hana" });
    const { circle } = await hangry.call("POST", "/api/circles", host.token, { name: "Friends" });
    const join = (name: string) => hangry.call("POST", "/api/auth/start", undefined, { email: testEmail(), name, code: circle.inviteCode });
    const alex = await join("Alex");
    const bea = await join("Bea");
    const cy = await join("Cy");
    const made = await hangry.call("POST", `/api/${kind}s`, host.token, {
      note: `Picnic ${kind}`,
      ...(kind === "plan" ? { description: longDescription } : {}),
    });
    const short = kind === "plan"
      ? (await hangry.call("POST", "/api/plans", host.token, { note: "Short plan", description: "Bring snacks." })).plan
      : null;
    const id = made[kind].id;
    await hangry.call("POST", `/api/${kind}s/${id}/reply`, alex.token, { reply: "in", guests: 2 });
    await hangry.call("POST", `/api/${kind}s/${id}/reply`, bea.token, { reply: "maybe" });
    await hangry.call("POST", `/api/${kind}s/${id}/reply`, cy.token, { reply: "declined" });
    hangry.confirmEmails();
    const context = await hangry.browser.newContext({ viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true, userAgent: UA });
    await skipWhatsNew(context);
    await context.addInitScript((token) => {
      localStorage.setItem("fn_token", token);
      localStorage.setItem("fn_installed", "1");
      localStorage.setItem("fn_install_later", String(Date.now()));
    }, host.token);
    const page = await context.newPage();
    try {
      await page.goto(hangry.baseUrl);
      if (short) {
        const shortDesc = page.locator(`.card-plan[data-plan="${short.id}"] .plan-desc`);
        await shortDesc.click();
        await expect(page.getByRole("dialog", { name: "People joining" })).toHaveCount(0);
      }
      const card = page.locator(`.card[data-${kind}="${id}"]`);
      await card.getByRole("button", { name: "Show people", exact: true }).click();
      const people = page.getByRole("dialog", { name: "People joining", exact: true });
      await expect(people).toBeVisible();
      await expect(people.getByRole("heading", { name: "People joining" })).toBeVisible();
      await expect(people.getByText(`Picnic ${kind}`, { exact: true })).toBeVisible();
      await expect(people.locator(".members-count")).toHaveText("4 coming");
      await expect(people.getByText("Hana · host", { exact: true })).toBeVisible();
      await expect(people.getByText("Alex · +2 is in", { exact: true })).toBeVisible();
      await expect(people.getByText("Bea is maybe", { exact: true })).toBeVisible();
      await expect(people.getByText("Cy can't", { exact: true })).toBeVisible();
      const box = await people.boundingBox();
      expect(box && box.y).toBeGreaterThan(0);
      fs.mkdirSync(shots, { recursive: true });
      await page.screenshot({ path: path.join(shots, `${kind}.png`), animations: "disabled" });
      await people.getByRole("button", { name: "Close" }).click();
      await expect(people).toHaveCount(0);
      if (kind === "plan") {
        // A long description expands in place on the card and opens nothing.
        const desc = card.locator(".plan-desc");
        await expect(desc).not.toHaveClass(/\bopen\b/);
        await desc.click({ position: { x: 10, y: 5 } });
        await expect(desc).toHaveClass(/\bopen\b/);
        await expect(desc).toHaveText(longDescription.trim());
        await expect(page.getByRole("dialog", { name: "People joining" })).toHaveCount(0);
        await desc.click({ position: { x: 10, y: 5 } });
        await expect(desc).not.toHaveClass(/\bopen\b/);
      }
      // Tapping the card opens the same sheet.
      await card.getByRole("button", { name: "Show people joining" }).click();
      await expect(page.getByRole("dialog", { name: "People joining", exact: true })).toBeVisible();
      await expect(page.getByRole("dialog", { name: "People joining", exact: true }).locator(".members-count")).toHaveText("4 coming");
    } finally {
      await context.close();
    }
  });
}
