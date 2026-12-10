import { state } from "../state.js";
import { api } from "../session.js";
import { render } from "../render.js";
import { chatTargetUrl, syncChatAlerts } from "../alerts.js";
import { tick } from "../replies.js";
import { scheduleErrorClear } from "../lib.js";
import { APP_VERSION } from "../app.js";
import { setChat } from "../chat-store.js";
import { fitEdge } from "../plans/event-photo-image.js";
import { BILL_SCAN_PREPARING, BILL_SCANNING } from "./bill-copy.js";
import {
  addBillItem,
  billActError,
  billPayload,
  billPostError,
  billScanError,
  draftFromScan,
  dropBillItem,
  newBillDraft,
  setBillItem,
  toggleBillPerson,
} from "./bill-logic.js";

const SCAN_EDGE = 1600;
const SCAN_QUALITY = 0.85;

/** Writes the bill sheet's draft to `state` and the signal. Only the sheet repaints; no app render() while typing. */
function setDraft(draft) {
  state.chatBill = draft;
  setChat({ chatBill: draft });
}

/** Opens the bill sheet in an event chat. A circle chat has no bills. */
export function openBill() {
  if (!state.chat || state.chat.kind === "circle") return;
  tick();
  state.chatBill = newBillDraft(Boolean(state.meta?.billScan));
  Object.assign(state, { chatReactFor: null, chatWho: null });
  setChat({ chatBill: state.chatBill, chatReactFor: null, chatWho: null });
  render();
}

/** Closes the sheet and drops the draft. */
export function closeBill() {
  if (!state.chatBill) return false;
  state.chatBill = null;
  setChat({ chatBill: null });
  render();
  document.querySelector(".chat-bill-btn")?.focus({ preventScroll: true });
  return true;
}

/** The "Enter by hand" choice: straight to the review step with an empty line. */
export function enterBillByHand() {
  if (state.chatBill) setDraft({ ...state.chatBill, step: "review", message: "" });
}

export function editBillItem(index, patch) {
  if (state.chatBill) setDraft(setBillItem(state.chatBill, index, patch));
}

export function addBillLine() {
  if (!state.chatBill) return;
  setDraft(addBillItem(state.chatBill));
  const names = document.querySelectorAll(".bill-name-input");
  names[names.length - 1]?.focus({ preventScroll: true });
}

export function removeBillLine(index) {
  if (state.chatBill) setDraft(dropBillItem(state.chatBill, index));
}

export function editBillTip(text) {
  if (state.chatBill) setDraft({ ...state.chatBill, tip: text });
}

export function setBillMode(mode) {
  if (state.chatBill) setDraft({ ...state.chatBill, mode });
}

export function toggleBillWho(id) {
  if (state.chatBill) setDraft(toggleBillPerson(state.chatBill, id));
}

/** The picked photo as a JPEG blob with its long side at most 1600 px. */
async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const size = fitEdge(image.naturalWidth, image.naturalHeight, SCAN_EDGE);
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, size.width, size.height);
    ctx.drawImage(image, 0, 0, size.width, size.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", SCAN_QUALITY));
    if (!blob) throw new Error("empty");
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** A receipt photo was chosen: shrink it, send it to the scan, and open the review step. A failure falls into manual entry. */
export async function onBillPhotoPicked(event) {
  const input = event.target;
  const file = input.files?.[0];
  input.value = "";
  if (!file || !state.chat || !state.chatBill) return;
  const target = { kind: state.chat.kind, id: state.chat.id };
  setDraft({ ...state.chatBill, busy: BILL_SCAN_PREPARING, message: "" });
  try {
    const blob = await shrink(file);
    if (!state.chatBill) return;
    setDraft({ ...state.chatBill, busy: BILL_SCANNING });
    const scan = await api(`${chatTargetUrl(target)}/bill-scan`, { method: "POST", raw: blob });
    if (state.chatBill) setDraft(draftFromScan(state.chatBill, scan));
  } catch (error) {
    if (error.status === 401 || !state.chatBill) return;
    setDraft({ ...state.chatBill, step: "review", busy: "", message: billScanError(error) });
  }
}

/** Posts the bill. On success the thread comes back with it and the sheet closes; a failure keeps the sheet open with the reason. */
export async function submitBill(event) {
  event.preventDefault();
  const draft = state.chatBill;
  if (!draft || draft.busy || !state.chat) return;
  const bill = billPayload(draft, state.chatThread?.going || []);
  if (!bill) return;
  tick();
  const target = { kind: state.chat.kind, id: state.chat.id };
  setDraft({ ...draft, busy: "post", message: "" });
  try {
    const chat = (await api(chatTargetUrl(target), { method: "POST", body: { bill, appVersion: APP_VERSION } })).chat;
    if (state.chat?.kind === target.kind && state.chat.id === target.id) state.chatThread = chat;
    state.chatStick = true;
    void syncChatAlerts(target);
    state.chatBill = null;
    setChat({ chatBill: null });
    render();
  } catch (error) {
    if (error.status === 401) return;
    if (state.chatBill) setDraft({ ...draft, busy: "", message: billPostError(error) });
  }
}

/** Sends a claim or paid change, then puts the server's bill into the thread. */
async function changeBill(message, action, body) {
  tick();
  try {
    const result = await api(`/api/messages/${encodeURIComponent(message.id)}/bill-${action}`, { method: "POST", body });
    const current = state.chatThread?.messages?.find((item) => item.id === message.id);
    if (current) current.bill = result.bill;
  } catch (error) {
    if (error.status === 401) return;
    state.error = billActError(error);
    scheduleErrorClear();
  }
  render();
}

/** Claims or unclaims an item for me, or for `userId` when I posted the bill. */
export function claimBillItem(message, index, userId) {
  return changeBill(message, "claim", userId ? { item: index, userId } : { item: index });
}

/** The poster marks someone as paid or not. */
export function markBillPaid(message, userId, paid) {
  return changeBill(message, "paid", { userId, paid });
}
