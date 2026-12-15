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

/** Types the plan into the text field of the open plan sheet, the way a user texts it. The fields under it fill live. */
export async function typePlan(page: Page, text: string): Promise<void> {
  await page.locator("form.sheet #sheet-note").fill(text);
}

/** Waits for the plan fields under the text field. They are always there, so an empty title and text only get "Plan" typed into the text field. */
export async function showCard(page: Page): Promise<void> {
  const card = page.locator("form.sheet #plan-card");
  await card.waitFor();
  if ((await page.locator("form.sheet #plan-card-title").inputValue()).trim()) return;
  const note = page.locator("form.sheet #sheet-note");
  if (!(await note.inputValue()).trim()) await note.fill("Plan");
}

/** Closes an open plan row (its editor turns back into the value) with the chevron at the end of the row. `row` is the row's selector, e.g. "#plan-row-place". */
export async function closeRow(page: Page, row: string): Promise<void> {
  await page.locator(`form.sheet ${row} .prow-close`).click();
}

/** Opens the When editor of the card: date, time and End time. It stays open if it already is. */
export async function openWhenEditor(page: Page): Promise<void> {
  await showCard(page);
  await ensureExpanded(page.locator("form.sheet #plan-card-edit-when"));
  await page.locator("form.sheet #plan-date").waitFor();
}

/** Fills the date input with three days after the earliest day it allows, unless it already has a day. A plan needs a day. */
export async function ensureDay(page: Page): Promise<void> {
  await openWhenEditor(page);
  const date = page.locator("form.sheet #plan-date");
  if (await date.inputValue()) return;
  const min = (await date.getAttribute("min")) ?? "";
  await date.fill(new Date(Date.parse(`${min}T00:00:00Z`) + 3 * 86_400_000).toISOString().slice(0, 10));
}

/** Presses Add plan, the way a spec that filled several fields saves. An empty text field gets `title` and an empty date gets a day. */
export async function submitPlan(page: Page, title = "Plan"): Promise<void> {
  const note = page.locator("form.sheet #sheet-note");
  if ((await note.count()) && !(await note.inputValue()).trim()) await note.fill(title);
  await ensureDay(page);
  const name = page.locator("form.sheet #plan-card-title");
  if (!(await name.inputValue()).trim()) await name.fill(title);
  await page.locator("form.sheet").getByRole("button", { name: "Add plan", exact: true }).click();
}

/** What a spec calls an extra, to the id of its row under the card. */
const ROW_ID: Record<string, string> = { Everyone: "who", "Who can see": "who", Note: "description", Description: "description", Link: "link", Repeat: "repeat" };

/** Opens an extra: a More row ("Description", "Link", "Repeat", "Who can see"), "End time" (in the When editor) or "Photo" (the camera). It stays open if it already is. */
export async function openAddChip(page: Page, name: string): Promise<void> {
  if (name === "End time") return openWhenEditor(page);
  if (name === "Photo") {
    await showCard(page);
    return ensureExpanded(page.locator("form.sheet #plan-card-photo"));
  }
  await ensureExpanded(page.locator(`form.sheet #plan-row-${ROW_ID[name]}`));
}

/** Opens the place picker (from the place row of the card) or the category field (from its pill). */
export async function openChipField(page: Page, id: "place" | "category"): Promise<void> {
  await showCard(page);
  if (id === "place") {
    await ensureExpanded(page.locator("form.sheet #plan-row-place"));
    await page.locator("form.sheet #where-query").waitFor();
    return;
  }
  await ensureExpanded(page.locator("form.sheet #plan-chip-category"));
}

/** Opens the End time field. The date and time inputs are in the same When editor. */
export async function openPlanDetails(page: Page): Promise<void> {
  await openWhenEditor(page);
}

/** Opens the More rows of the open Plan sheet (the card parts need text first: see openChipField, openPlanDetails). It ends scrolled to the top. */
export async function openAllPlanFields(page: Page): Promise<void> {
  for (const name of ["Description", "Link", "Repeat", "Who can see"]) await openAddChip(page, name);
  await page.locator("form.sheet .sheet-scroll").evaluate((node) => { node.scrollTop = 0; });
}

/**
 * Red orb: the one plan sheet. Then every More row is
 * opened (openAllPlanFields), so a spec can reach any of them. The text field starts empty.
 */
export async function openPlanSheet(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Let friends know you're free now" }).click();
  await openAllPlanFields(page);
}

/** Opens the More options row of the open Free now sheet. It stays open if it already is. */
export async function openMoreOptions(page: Page): Promise<void> {
  const row = page.locator("form.sheet").getByRole("button", { name: "More options", exact: true });
  if ((await row.getAttribute("aria-expanded")) !== "true") await row.click();
  await page.locator("form.sheet .more-options-body").waitFor();
}
