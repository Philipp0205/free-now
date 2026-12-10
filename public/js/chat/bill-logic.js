import { BILL_ACT_FAILED, BILL_ACT_GONE, BILL_OFFLINE, BILL_POST_FAILED, BILL_SCAN_FAILED } from "./bill-copy.js";

/** Pure bill rules for the sheet and the thread. No DOM here. Keep the numbers in step with src/chat/bill.ts. */

export const BILL_MAX_ITEMS = 60;
const CENTS_MAX = 1_000_000;

/** "12,5", "12.50" or "€12.50" as whole cents, or null when it is not a price above zero. */
export function parseEuros(text) {
  const clean = String(text ?? "").replace(/[€\s]/g, "").replace(",", ".");
  const match = /^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(clean);
  if (!match) return null;
  const cents = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return cents > 0 && cents <= CENTS_MAX ? cents : null;
}

/** Cents as "12.50" for a field. */
export function centsText(cents) {
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;
}

/** "€84.50", or "USD 84.50" for another currency. */
export function formatMoney(cents, currency = "EUR") {
  return currency === "EUR" ? `€${centsText(cents)}` : `${currency} ${centsText(cents)}`;
}

/** A fresh sheet: the start step, one empty line. `scan` says whether the photo option shows. */
export function newBillDraft(scan) {
  return { step: "start", scan, busy: "", message: "", items: [{ name: "", amount: "" }], tip: "", mode: "even", skip: [], currency: "EUR", scanTotal: null };
}

/** The review step filled from the server's scan. */
export function draftFromScan(draft, scan) {
  return {
    ...draft,
    step: "review",
    busy: "",
    message: "",
    items: scan.items.map((item) => ({ name: item.name, amount: centsText(item.amountCents) })),
    tip: scan.tipCents > 0 ? centsText(scan.tipCents) : "",
    currency: scan.currency,
    // The printed total stays, so editing lines away from it shows the hint too.
    scanTotal: scan.totalCents,
  };
}

export function setBillItem(draft, index, patch) {
  return { ...draft, items: draft.items.map((item, i) => (i === index ? { ...item, ...patch } : item)) };
}

export function addBillItem(draft) {
  if (draft.items.length >= BILL_MAX_ITEMS) return draft;
  return { ...draft, items: [...draft.items, { name: "", amount: "" }] };
}

/** Drops one line, and never the last one. */
export function dropBillItem(draft, index) {
  if (draft.items.length <= 1) return draft;
  return { ...draft, items: draft.items.filter((_, i) => i !== index) };
}

/** Ticks or unticks one person for an even split. */
export function toggleBillPerson(draft, id) {
  const skip = draft.skip.includes(id) ? draft.skip.filter((other) => other !== id) : [...draft.skip, id];
  return { ...draft, skip };
}

const blankRow = (item) => !item.name.trim() && !item.amount.trim();

/** The tip in cents: 0 when empty, null when it is not an amount. */
function tipCents(draft) {
  return draft.tip.trim() ? parseEuros(draft.tip) : 0;
}

/** The lines with an amount, in cents. Blank lines are skipped. A filled line with a bad amount makes the draft invalid (null). */
function filledItems(draft) {
  const rows = draft.items.filter((item) => !blankRow(item));
  const items = rows.map((item) => ({ name: item.name.trim() || "Item", amountCents: parseEuros(item.amount) }));
  return items.length > 0 && items.length <= BILL_MAX_ITEMS && items.every((item) => item.amountCents !== null) ? items : null;
}

/** What the sheet shows as the total while you type: valid lines plus the tip. */
export function draftTotal(draft) {
  const lines = draft.items.reduce((sum, item) => sum + (parseEuros(item.amount) ?? 0), 0);
  return lines + (tipCents(draft) ?? 0);
}

/** Whether to warn that the lines differ from the total the scan read. */
export function showMismatch(draft) {
  return draft.scanTotal !== null && draft.scanTotal !== draftTotal(draft);
}

/** The people an even split goes between: everyone going who is still ticked. */
export function evenPeople(draft, going) {
  return going.filter((id) => !draft.skip.includes(id));
}

/** What the server takes, or null until the draft is complete. `going` is the ids of everyone going. */
export function billPayload(draft, going) {
  const items = filledItems(draft);
  const tip = tipCents(draft);
  if (!items || tip === null) return null;
  const people = draft.mode === "even" ? evenPeople(draft, going) : going;
  if (people.length === 0) return null;
  return { mode: draft.mode, items, tipCents: tip, currency: draft.currency, people };
}

/** The friendly line for a failed post. */
export function billPostError(error) {
  return error.status === 0 ? BILL_OFFLINE : BILL_POST_FAILED;
}

/** The line for a failed scan: the server's own words, which say to enter it by hand. */
export function billScanError(error) {
  if (error.status === 0) return BILL_OFFLINE;
  return /enter it by hand/i.test(error.message || "") ? error.message : BILL_SCAN_FAILED;
}

/** The friendly line for a failed claim or paid change. */
export function billActError(error) {
  if (error.status === 0) return BILL_OFFLINE;
  return error.status === 403 || error.status === 404 ? BILL_ACT_GONE : BILL_ACT_FAILED;
}

/** What the others in the bill still owe the poster, in cents. Paid shares and the poster's own are left out. */
export function stillOwed(bill) {
  return bill.shares.filter((share) => share.id !== bill.payer.id && !share.paid).reduce((sum, share) => sum + share.cents, 0);
}
