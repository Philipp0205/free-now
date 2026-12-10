import type { DatabaseSync } from "node:sqlite";
import { HttpError } from "../lib/http.js";
import { formatCents, paypalAmountUrl, visiblePaymentUrls, visibleWeroEmails } from "../lib/payment-url.js";
import { evenSplit, itemSplit } from "./bill-math.js";

/** What a bill is called wherever only words fit: previews, quotes, notices. */
export const BILL_LABEL = "Bill";
export const BILL_MAX_ITEMS = 60;
export const BILL_NAME_MAX = 80;
/** Largest line, tip or total the app takes, in cents. */
export const BILL_CENTS_MAX = 1_000_000;

export type BillItem = { name: string; amountCents: number };
export type Bill = { mode: "even" | "items"; items: BillItem[]; tipCents: number; currency: string; people: string[] };

type Person = { id: string; name: string };
export type BillSummary = {
  mode: "even" | "items";
  currency: string;
  totalCents: number;
  tipCents: number;
  items: Array<{ index: number; name: string; amountCents: number; claimers: Person[]; mine: boolean }>;
  shares: Array<{ id: string; name: string; cents: number; paid: boolean }>;
  unassignedCents: number;
  payer: { id: string; name: string; paypalUrl: string | null; weroEmail: string | null };
  mine: { cents: number; paid: boolean } | null;
};

/** One line of text: control characters and runs of spaces collapse. Null when not a string. */
export function oneLine(raw: unknown, max: number): string | null {
  if (typeof raw !== "string") return null;
  return raw.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

/** A money amount in whole cents from a finite number (rounded), or null when it is not one. */
export function wholeCents(raw: unknown): number | null {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return null;
  return Math.round(raw);
}

/** A bill read from untrusted input, or an error line for the poster. */
function parseBill(raw: unknown): { ok: true; bill: Bill } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, error: "Add the bill." };
  const input = raw as Record<string, unknown>;
  if (input.mode !== "even" && input.mode !== "items") return { ok: false, error: "Pick how to split it." };
  if (!Array.isArray(input.items) || input.items.length < 1 || input.items.length > BILL_MAX_ITEMS) {
    return { ok: false, error: `Add 1 to ${BILL_MAX_ITEMS} items.` };
  }
  const items: BillItem[] = [];
  for (const row of input.items) {
    const entry = row && typeof row === "object" ? (row as Record<string, unknown>) : {};
    const name = oneLine(entry.name, BILL_NAME_MAX);
    const cents = wholeCents(entry.amountCents);
    if (!name) return { ok: false, error: "Every item needs a name." };
    if (cents === null || cents <= 0 || cents > BILL_CENTS_MAX) return { ok: false, error: "Every item needs an amount." };
    items.push({ name, amountCents: cents });
  }
  const tip = input.tipCents == null ? 0 : wholeCents(input.tipCents);
  if (tip === null || tip < 0 || tip > BILL_CENTS_MAX) return { ok: false, error: "The tip is not an amount." };
  const currency = typeof input.currency === "string" && /^[A-Z]{3}$/.test(input.currency) ? input.currency : "EUR";
  const people = Array.isArray(input.people) ? [...new Set(input.people.filter((id): id is string => typeof id === "string"))] : [];
  return { ok: true, bill: { mode: input.mode, items, tipCents: tip, currency, people } };
}

/**
 * A bill to post. `going` is everyone going, in order. Assign mode splits between all of them; even mode between the
 * ones the poster ticked (all, when none were sent), always kept to people who are going.
 */
export function cleanBill(raw: unknown, going: string[]): { ok: true; bill: Bill } | { ok: false; error: string } {
  const parsed = parseBill(raw);
  if (!parsed.ok) return parsed;
  const asked = (raw as Record<string, unknown>).people == null ? going : parsed.bill.people;
  const people = parsed.bill.mode === "items" ? going : going.filter((id) => asked.includes(id));
  if (people.length === 0) return { ok: false, error: "Pick who is splitting it." };
  return { ok: true, bill: { ...parsed.bill, people } };
}

export function billBody(bill: Bill): string {
  return JSON.stringify({ mode: bill.mode, items: bill.items, tipCents: bill.tipCents, currency: bill.currency, people: bill.people });
}

/** The stored message body, read back. Null when it is not a bill, so a bad row renders as plain words. */
export function readBillBody(body: string): Bill | null {
  try {
    const parsed = parseBill(JSON.parse(body));
    return parsed.ok && parsed.bill.people.length > 0 ? parsed.bill : null;
  } catch {
    return null;
  }
}

export function billTotal(bill: Bill): number {
  return bill.items.reduce((sum, item) => sum + item.amountCents, 0) + bill.tipCents;
}

/** "€84.50", or "USD 84.50" for another currency. */
export function moneyText(cents: number, currency: string): string {
  return currency === "EUR" ? `€${formatCents(cents)}` : `${currency} ${formatCents(cents)}`;
}

/** Ids of everyone going to the event, host first, who also belong to the chat's audience. */
export function goingIds(db: DatabaseSync, chat: { kind: string; ref_id: string; host_id: string | null }, audience: string[]): string[] {
  const table = chat.kind === "social" ? "social_joins" : "plan_joins";
  const column = chat.kind === "social" ? "social_id" : "plan_id";
  const rows = db.prepare(
    `SELECT user_id FROM ${table} WHERE ${column} = ? AND blocked = 0 AND reply IN ('coming', 'join', 'in') ORDER BY rowid`,
  ).all(chat.ref_id) as Array<{ user_id: string }>;
  const ids = [...(chat.host_id ? [chat.host_id] : []), ...rows.map((row) => row.user_id)];
  return [...new Set(ids)].filter((id) => audience.includes(id));
}

type BillMessage = { id: string; body: string; user_id: string; name: string };

/** Splits, claims, paid marks and the poster's pay links for each bill message given. Other messages are left out. */
export function billsFor(db: DatabaseSync, messages: BillMessage[], viewerId: string): Map<string, BillSummary> {
  const out = new Map<string, BillSummary>();
  const bills = messages.map((message) => ({ message, bill: readBillBody(message.body) })).filter((row) => row.bill);
  if (bills.length === 0) return out;
  const ids = bills.map((row) => row.message.id);
  const marks = ids.map(() => "?").join(", ");
  const claims = db.prepare(`SELECT message_id, item_index, user_id FROM bill_claims WHERE message_id IN (${marks})`).all(...ids) as Array<{ message_id: string; item_index: number; user_id: string }>;
  const paid = db.prepare(`SELECT message_id, user_id FROM bill_paid WHERE message_id IN (${marks})`).all(...ids) as Array<{ message_id: string; user_id: string }>;
  const names = nameMap(db, bills.flatMap((row) => [...row.bill!.people, row.message.user_id]));
  const links = visiblePaymentUrls(db, viewerId);
  const weros = visibleWeroEmails(db, viewerId);
  for (const { message, bill } of bills) {
    const mine = (row: { message_id: string }) => row.message_id === message.id;
    const summary = summarize(message, bill!, claims.filter(mine), new Set(paid.filter(mine).map((row) => row.user_id)), names, viewerId);
    // Someone in the chat who is not in the bill sees only that there is one, not who owes what.
    if (viewerId !== message.user_id && !bill!.people.includes(viewerId)) {
      out.set(message.id, { ...summary, items: [], shares: [], tipCents: 0, unassignedCents: 0 });
      continue;
    }
    summary.payer.weroEmail = weros.get(message.user_id) ?? null;
    if (summary.mine && bill!.currency === "EUR" && viewerId !== message.user_id) {
      summary.payer.paypalUrl = paypalAmountUrl(links.get(message.user_id), summary.mine.cents);
    }
    out.set(message.id, summary);
  }
  return out;
}

function nameMap(db: DatabaseSync, ids: string[]): Map<string, string> {
  const unique = [...new Set(ids)];
  const rows = db.prepare(`SELECT id, name FROM users WHERE id IN (${unique.map(() => "?").join(", ")})`).all(...unique) as Array<{ id: string; name: string }>;
  return new Map(rows.map((row) => [row.id, row.name]));
}

function summarize(
  message: BillMessage,
  bill: Bill,
  claims: Array<{ item_index: number; user_id: string }>,
  paid: Set<string>,
  names: Map<string, string>,
  viewerId: string,
): BillSummary {
  const who = (id: string): Person => ({ id, name: names.get(id) ?? "" });
  const claimedBy = bill.items.map((_, index) => bill.people.filter((id) => claims.some((claim) => claim.item_index === index && claim.user_id === id)));
  const split = bill.mode === "even"
    ? evenSplit(billTotal(bill), bill.people.length)
    : itemSplit(bill.items.map((item) => item.amountCents), claimedBy.map((list) => list.map((id) => bill.people.indexOf(id))), bill.tipCents, bill.people.length);
  const shares = bill.people.map((id, at) => ({ ...who(id), cents: split.shares[at], paid: id === message.user_id || paid.has(id) }));
  const mine = shares.find((share) => share.id === viewerId);
  return {
    mode: bill.mode,
    currency: bill.currency,
    totalCents: billTotal(bill),
    tipCents: bill.tipCents,
    items: bill.items.map((item, index) => ({
      index,
      name: item.name,
      amountCents: item.amountCents,
      claimers: bill.mode === "items" ? claimedBy[index].map(who) : [],
      mine: claimedBy[index].includes(viewerId),
    })),
    shares,
    unassignedCents: split.unassignedCents,
    payer: { ...who(message.user_id), paypalUrl: null, weroEmail: null },
    mine: mine ? { cents: mine.cents, paid: mine.paid } : null,
  };
}

/** Claims or unclaims one item. Anyone in the bill does it for themselves; only the poster does it for someone else. */
export function toggleClaim(db: DatabaseSync, message: BillMessage, actorId: string, rawItem: unknown, rawUser: unknown): void {
  const bill = readBillBody(message.body);
  if (!bill) throw new HttpError(400, "That isn't a bill.");
  if (bill.mode !== "items") throw new HttpError(400, "This bill is split evenly.");
  if (!Number.isInteger(rawItem) || (rawItem as number) < 0 || (rawItem as number) >= bill.items.length) throw new HttpError(400, "Pick one of the items.");
  const target = typeof rawUser === "string" && rawUser ? rawUser : actorId;
  if (target !== actorId && actorId !== message.user_id) throw new HttpError(403, "Only the person who posted the bill can assign items.");
  if (!bill.people.includes(actorId) || !bill.people.includes(target)) throw new HttpError(403, "You are not in this bill.");
  const gone = Number(db.prepare("DELETE FROM bill_claims WHERE message_id = ? AND item_index = ? AND user_id = ?").run(message.id, rawItem as number, target).changes);
  if (gone === 0) db.prepare("INSERT INTO bill_claims (message_id, item_index, user_id) VALUES (?, ?, ?)").run(message.id, rawItem as number, target);
}

/** The poster marks someone else as paid, or not. */
export function setBillPaid(db: DatabaseSync, message: BillMessage, actorId: string, rawUser: unknown, rawPaid: unknown, now: number): void {
  const bill = readBillBody(message.body);
  if (!bill) throw new HttpError(400, "That isn't a bill.");
  if (actorId !== message.user_id) throw new HttpError(403, "Only the person who posted the bill can mark it paid.");
  if (typeof rawUser !== "string" || !bill.people.includes(rawUser) || rawUser === message.user_id) throw new HttpError(400, "Pick someone who owes you.");
  if (typeof rawPaid !== "boolean") throw new HttpError(400, "Say whether they paid.");
  if (rawPaid) {
    db.prepare("INSERT INTO bill_paid (message_id, user_id, at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING").run(message.id, rawUser, now);
  } else {
    db.prepare("DELETE FROM bill_paid WHERE message_id = ? AND user_id = ?").run(message.id, rawUser);
  }
}
