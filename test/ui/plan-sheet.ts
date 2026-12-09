import type { Locator, Page } from "playwright-core";

/** Types into the "Who is it for" combobox inside `scope` and picks the option called `name`. */
export async function pickPerson(scope: Locator, typed: string, name: string): Promise<void> {
  await scope.getByRole("combobox", { name: "Who is it for" }).fill(typed);
  await scope.getByRole("option", { name, exact: true }).click();
}

/** Opens the summary row of the open Plan sheet, so #sheet-note, #plan-date, #plan-time and the end fields can be filled. It stays open if it already is. */
export async function openPlanDetails(page: Page): Promise<void> {
  const row = page.locator("form.sheet").getByRole("button", { name: /^Plan details/ });
  if ((await row.getAttribute("aria-expanded")) !== "true") await row.click();
  await page.locator("form.sheet #plan-summary-body").waitFor();
}

/** Red orb, then Plan for another day: the one way to start a plan from Now. The summary row is opened. */
export async function openPlanSheet(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Let friends know you're free now" }).click();
  await page.locator("form.sheet").getByRole("button", { name: "Plan for another day" }).click();
  await openPlanDetails(page);
  await page.locator("#plan-date").waitFor();
}

/** Opens the More options row of the open Free now sheet. It stays open if it already is. */
export async function openMoreOptions(page: Page): Promise<void> {
  const row = page.locator("form.sheet").getByRole("button", { name: "More options", exact: true });
  if ((await row.getAttribute("aria-expanded")) !== "true") await row.click();
  await page.locator("form.sheet .more-options-body").waitFor();
}
