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

/** The step (1 to 3) the open Plan sheet shows, read from its progress bar. */
export async function planStep(page: Page): Promise<number> {
  return Number(await page.locator("form.sheet [role=progressbar]").getAttribute("aria-valuenow"));
}

/**
 * Moves the open Plan sheet to step `n` with Next or Back. Next needs a name, so an empty title gets `title`
 * first (a title the spec typed is kept). Every value stays, because the drafts live in state.
 */
export async function goToPlanStep(page: Page, n: 1 | 2 | 3, title = "Plan"): Promise<void> {
  const sheet = page.locator("form.sheet");
  for (let step = await planStep(page); step !== n; step = await planStep(page)) {
    if (step > n) {
      await sheet.getByRole("button", { name: "Back", exact: true }).click();
    } else {
      const note = sheet.locator("#sheet-note");
      if (step === 1 && !(await note.inputValue()).trim()) await note.fill(title);
      await sheet.getByRole("button", { name: "Next", exact: true }).click();
    }
    await page.waitForFunction((to) => document.querySelector("form.sheet [role=progressbar]")?.getAttribute("aria-valuenow") === String(to), step > n ? step - 1 : step + 1);
  }
}

/** Goes to step 3 and presses Add plan, the way a spec that filled several fields saves. */
export async function submitPlan(page: Page, title = "Plan"): Promise<void> {
  await goToPlanStep(page, 3, title);
  await page.locator("form.sheet").getByRole("button", { name: "Add plan", exact: true }).click();
}

/** Opens step 2, where the When panel always shows. */
export async function openWhenPanel(page: Page): Promise<void> {
  await goToPlanStep(page, 2);
  await page.locator("form.sheet #plan-when-panel").waitFor();
}

/** Where each optional field lives: step 3 for the chips, the always shown fields on their own step. */
const ADD_STEP: Record<string, 1 | 3> = { Photo: 1, Note: 3, Link: 3 };

/**
 * Goes to the step of an optional field and opens it ("End time", "Repeat", "Everyone" are chips on step 3 and stay open if
 * they already are; "Note", "Link" and "Photo" are shown directly, so only the step changes).
 */
export async function openAddChip(page: Page, name: string): Promise<void> {
  await goToPlanStep(page, ADD_STEP[name] ?? 3);
  if (name in ADD_STEP) return;
  await ensureExpanded(page.locator("form.sheet").getByRole("button", { name, exact: true }));
}

/** Goes to the step of "place" (the place picker, step 2) or "category" (its chip, step 1, opened). */
export async function openChipField(page: Page, id: "place" | "category"): Promise<void> {
  if (id === "place") {
    await openWhenPanel(page);
    await page.locator("form.sheet .where").waitFor();
    return;
  }
  await goToPlanStep(page, 1);
  await ensureExpanded(page.locator("form.sheet #plan-chip-category"));
}

/** Opens the native date input (Pick tile) and custom time input (Custom tile) on step 2, then the End time field on step 3, and ends on step 2. */
export async function openPlanDetails(page: Page): Promise<void> {
  const sheet = page.locator("form.sheet");
  await openAddChip(page, "End time");
  await openWhenPanel(page);
  if (!(await sheet.locator("#plan-date").count())) await sheet.getByRole("button", { name: "Pick date", exact: true }).click();
  if (!(await sheet.locator("#plan-time").count())) await sheet.getByRole("button", { name: "Custom", exact: true }).click();
  await sheet.locator("#plan-date").waitFor();
}

/** Opens every optional part of the open Plan sheet, step by step (see openPlanDetails, openChipField, openAddChip). It ends on step 1. */
export async function openAllPlanFields(page: Page): Promise<void> {
  await openChipField(page, "category");
  await openPlanDetails(page);
  await openChipField(page, "place");
  for (const name of ["Repeat", "Everyone"]) await openAddChip(page, name);
  await goToPlanStep(page, 1);
}

/**
 * Red orb, then Plan for another day: the one way to start a plan from Now. Then every optional part of the sheet is
 * opened (openAllPlanFields), so a spec can reach any field. The sheet ends on step 1, with an empty title.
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
