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

/** Types the plan into the one text input of the open Plan sheet, the way a user texts it. */
export async function typePlan(page: Page, text: string): Promise<void> {
  await page.locator("form.sheet #sheet-note").fill(text);
}

/** Fills the date input with three days after the earliest day it allows, unless it already has a day. A plan needs a day. */
export async function ensureDay(page: Page): Promise<void> {
  const date = page.locator("form.sheet #plan-date");
  if (await date.inputValue()) return;
  const min = (await date.getAttribute("min")) ?? "";
  await date.fill(new Date(Date.parse(`${min}T00:00:00Z`) + 3 * 86_400_000).toISOString().slice(0, 10));
}

/** Presses Add plan, the way a spec that filled several fields saves. An empty text input gets `title` and an empty date gets a day. */
export async function submitPlan(page: Page, title = "Plan"): Promise<void> {
  const note = page.locator("form.sheet #sheet-note");
  if (!(await note.inputValue()).trim()) await note.fill(title);
  await ensureDay(page);
  await page.locator("form.sheet").getByRole("button", { name: "Add plan", exact: true }).click();
}

/** What a spec calls an extra, to the name of its chip under the card. */
const CHIP_NAME: Record<string, string> = { Everyone: "Who can see", Note: "Description" };

/** Opens an extra under the card ("Description", "Link", "Repeat", "End time", "Who can see", "Photo"). It stays open if it already is. */
export async function openAddChip(page: Page, name: string): Promise<void> {
  await ensureExpanded(page.locator("form.sheet").getByRole("button", { name: CHIP_NAME[name] ?? name, exact: true }));
}

/** Opens the place picker (from the place row of the card) or the category field (from its chip). */
export async function openChipField(page: Page, id: "place" | "category"): Promise<void> {
  if (id === "place") {
    await ensureExpanded(page.locator("form.sheet #plan-card-place"));
    await page.locator("form.sheet .where").waitFor();
    return;
  }
  await ensureExpanded(page.locator("form.sheet #plan-chip-category"));
}

/** Opens the End time field. The native date and time inputs are always on the card. */
export async function openPlanDetails(page: Page): Promise<void> {
  await openAddChip(page, "End time");
  await page.locator("form.sheet #plan-date").waitFor();
}

/** Opens every optional part of the open Plan sheet except the place picker and the photo (see openPlanDetails, openChipField, openAddChip). It ends scrolled to the top. */
export async function openAllPlanFields(page: Page): Promise<void> {
  await openChipField(page, "category");
  await openPlanDetails(page);
  for (const name of ["Description", "Link", "Repeat", "Who can see"]) await openAddChip(page, name);
  await page.locator("form.sheet .sheet-scroll").evaluate((node) => { node.scrollTop = 0; });
}

/**
 * Red orb, then the Plan for later tab: the one way to start a plan from Now. Then every optional part of the sheet is
 * opened (openAllPlanFields), so a spec can reach any field. The text input starts empty.
 */
export async function openPlanSheet(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Let friends know you're free now" }).click();
  await page.locator("#sheet-tab-plan").click();
  await openAllPlanFields(page);
}

/** Opens the More options row of the open Free now sheet. It stays open if it already is. */
export async function openMoreOptions(page: Page): Promise<void> {
  const row = page.locator("form.sheet").getByRole("button", { name: "More options", exact: true });
  if ((await row.getAttribute("aria-expanded")) !== "true") await row.click();
  await page.locator("form.sheet .more-options-body").waitFor();
}
