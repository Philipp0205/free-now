import type { Locator, Page } from "playwright-core";

/** Types into the "Who is it for" combobox inside `scope` and picks the option called `name`. */
export async function pickPerson(scope: Locator, typed: string, name: string): Promise<void> {
  await scope.getByRole("combobox", { name: "Who is it for" }).fill(typed);
  await scope.getByRole("option", { name, exact: true }).click();
}

/** Clicks a chip or tile unless it already says it is expanded. */
async function ensureExpanded(button: Locator): Promise<void> {
  if ((await button.getAttribute("aria-expanded")) !== "true") await button.click();
}

/** Opens the When panel of the open Plan sheet (the date or time chip). It stays open if it already is. */
export async function openWhenPanel(page: Page): Promise<void> {
  const sheet = page.locator("form.sheet");
  if (!(await sheet.locator("#plan-when-panel").count())) await sheet.locator("#plan-chip-date").click();
  await sheet.locator("#plan-when-panel").waitFor();
}

/** Opens the optional field behind an Add chip ("End time", "Repeat", "Link", "Note", "Photo", "Everyone"). It stays open if it already is. */
export async function openAddChip(page: Page, name: string): Promise<void> {
  await ensureExpanded(page.locator("form.sheet").getByRole("button", { name, exact: true }));
}

/** Opens the field behind a chip of the first row ("Where?" is the place chip, "Category" the category chip). */
export async function openChipField(page: Page, id: "place" | "category"): Promise<void> {
  await ensureExpanded(page.locator(`form.sheet #plan-chip-${id}`));
}

/** Opens the When panel with its native date input (Pick tile), custom time input (Custom tile) and the End time field, so #plan-date, #plan-time and #free-end-time exist. */
export async function openPlanDetails(page: Page): Promise<void> {
  const sheet = page.locator("form.sheet");
  await openWhenPanel(page);
  if (!(await sheet.locator("#plan-date").count())) await sheet.getByRole("button", { name: "Pick date", exact: true }).click();
  if (!(await sheet.locator("#plan-time").count())) await sheet.getByRole("button", { name: "Custom", exact: true }).click();
  await openAddChip(page, "End time");
  await sheet.locator("#plan-date").waitFor();
}

/** Opens every part of the open Plan sheet: When panel with the date and time inputs, place, category and each Add field. The sheet is scrolled back to the title. */
export async function openAllPlanFields(page: Page): Promise<void> {
  await openPlanDetails(page);
  await openChipField(page, "place");
  await openChipField(page, "category");
  for (const name of ["Repeat", "Link", "Note", "Photo", "Everyone"]) await openAddChip(page, name);
  await page.locator("form.sheet #sheet-note").scrollIntoViewIfNeeded();
}

/**
 * Red orb, then Plan for another day: the one way to start a plan from Now. Then every part of the sheet is opened
 * (openAllPlanFields), so a spec can reach any field.
 */
export async function openPlanSheet(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Let friends know you're free now" }).click();
  await page.locator("form.sheet").getByRole("button", { name: "Plan for another day" }).click();
  await openAllPlanFields(page);
}

/** Opens the More options row of the open Free now sheet. It stays open if it already is. */
export async function openMoreOptions(page: Page): Promise<void> {
  const row = page.locator("form.sheet").getByRole("button", { name: "More options", exact: true });
  if ((await row.getAttribute("aria-expanded")) !== "true") await row.click();
  await page.locator("form.sheet .more-options-body").waitFor();
}
