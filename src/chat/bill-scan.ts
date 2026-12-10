import type http from "node:http";
import type { AppDeps } from "../app.js";
import type { Config } from "../config.js";
import type { UserRow } from "../db.js";
import { readAvatarBody } from "../lib/avatar.js";
import { eventPhotoKind } from "../lib/event-photo.js";
import { HttpError, sendJson } from "../lib/http.js";
import { parseId, readRequestedCircle } from "../lib/validate.js";
import { BILL_CENTS_MAX, BILL_MAX_ITEMS, BILL_NAME_MAX, oneLine, wholeCents, type BillItem } from "./bill.js";
import { assertCanPostBill } from "./chat.js";

const SCAN_PATH = /^\/api\/(socials|plans)\/([^/]+)\/chat\/bill-scan$/;
/** A phone photo shrunk to 1600px is far under this. */
const SCAN_MAX_BYTES = 4 * 1024 * 1024;
const SCAN_FAILED = "Could not read that bill. Enter it by hand.";
const PROMPT =
  "Read this receipt photo. Answer with strict JSON only, no prose and no code fence, in exactly this shape: " +
  '{"items":[{"name":string,"qty":int,"amountCents":int}],"subtotalCents":int,"tipCents":int,"totalCents":int,"currency":"EUR"}. ' +
  "amountCents is the line total in cents for that row (quantity included). tipCents is the tip or service charge, 0 if none. " +
  "All money is an integer number of cents. currency is the 3 letter code.";

export type ScanResult = { items: BillItem[]; tipCents: number; currency: string; totalCents: number; mismatch: boolean };

/** True for the bill scan upload routes. */
export function isBillScanPath(pathname: string): boolean {
  return SCAN_PATH.test(pathname);
}

/** The model's text as a clamped bill, or null when it is not usable. Never trusts the model. */
export function cleanScan(text: string): ScanResult | null {
  let data: unknown;
  try {
    const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
    data = JSON.parse((fenced ? fenced[1] : text).trim());
  } catch {
    return null;
  }
  if (!data || typeof data !== "object" || !Array.isArray((data as Record<string, unknown>).items)) return null;
  const input = data as Record<string, unknown>;
  const items = (input.items as unknown[]).slice(0, BILL_MAX_ITEMS).flatMap(scanItem);
  if (items.length === 0) return null;
  const tip = Math.min(Math.max(wholeCents(input.tipCents) ?? 0, 0), BILL_CENTS_MAX);
  const sum = items.reduce((total, item) => total + item.amountCents, 0) + tip;
  const stated = wholeCents(input.totalCents);
  const totalCents = stated !== null && stated > 0 ? stated : sum;
  const currency = typeof input.currency === "string" && /^[A-Z]{3}$/.test(input.currency) ? input.currency : "EUR";
  return { items, tipCents: tip, currency, totalCents, mismatch: sum !== totalCents };
}

/** One row of the model's list, or nothing when its amount is not a usable price. */
function scanItem(raw: unknown): BillItem[] {
  const row = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const cents = wholeCents(row.amountCents);
  if (cents === null || cents <= 0 || cents > BILL_CENTS_MAX) return [];
  const qty = Number.isInteger(row.qty) && (row.qty as number) >= 1 && (row.qty as number) <= 99 ? (row.qty as number) : 1;
  const name = oneLine(row.name, BILL_NAME_MAX) || "Item";
  return [{ name: qty > 1 ? `${qty}x ${name}`.slice(0, BILL_NAME_MAX) : name, amountCents: cents }];
}

/** The text of the model's first reply, from a chat completions body. */
function replyText(body: unknown): string {
  const content = (body as { choices?: Array<{ message?: { content?: unknown } }> })?.choices?.[0]?.message?.content;
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map((part) => (part && typeof part.text === "string" ? part.text : "")).join("");
}

/** Sends the photo to the gateway and returns the clamped bill. The photo lives only in this call. 502 on any failure. */
export async function scanBill(config: Config, data: Buffer, mime: string): Promise<ScanResult> {
  if (!config.billLlmBase || !config.billLlmKey) throw new HttpError(503, "Bill scanning is not set up. Enter it by hand.");
  try {
    const response = await fetch(`${config.billLlmBase}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${config.billLlmKey}` },
      body: JSON.stringify({
        model: config.billLlmModel,
        temperature: 0,
        messages: [{
          role: "user",
          content: [
            { type: "text", text: PROMPT },
            { type: "image_url", image_url: { url: `data:${mime};base64,${data.toString("base64")}` } },
          ],
        }],
      }),
      signal: AbortSignal.timeout(config.billLlmTimeoutMs),
    });
    if (!response.ok) throw new Error(`status ${response.status}`);
    const result = cleanScan(replyText(await response.json()));
    if (result) return result;
  } catch {
    /* nothing from the gateway is logged: it could carry the receipt */
  }
  throw new HttpError(502, SCAN_FAILED);
}

/** POST a receipt photo for an event chat. Read before the JSON body parser, like chat photos. */
export async function handleBillScan(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  deps: AppDeps,
  method: string,
  url: URL,
  me: UserRow,
): Promise<void> {
  try {
    const match = SCAN_PATH.exec(url.pathname);
    if (!match || method !== "POST") throw new HttpError(405, "method not allowed");
    assertCanPostBill(deps, me.id, match[1] === "socials" ? "social" : "plan", parseId(match[2]), readRequestedCircle(req, url, {}));
    if (!deps.config.billLlmBase || !deps.config.billLlmKey) throw new HttpError(503, "Bill scanning is not set up. Enter it by hand.");
    const data = await readAvatarBody(req, SCAN_MAX_BYTES);
    if (!data) throw new HttpError(413, "That photo is too big.");
    const kind = eventPhotoKind(data);
    if (!kind) throw new HttpError(415, "Send a JPEG, PNG or WebP photo.");
    sendJson(res, 200, await scanBill(deps.config, data, kind.mime));
  } catch (error) {
    req.resume();
    throw error;
  }
}
