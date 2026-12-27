import { signal } from "@preact/signals";
import { state } from "../state.js";
import { api } from "../session.js";
import { render } from "../render.js";
import { WA_FAILED } from "./wa-copy.js";

/** The propose sheet: null when closed, else the groups to pick from and any error. */
export const waSheet = signal(null);

function eventKind(thread) {
  return thread?.kind === "social" ? "socials" : thread?.kind === "plan" ? "plans" : null;
}

/** Puts the server's new sync state into the open thread and repaints. */
function applySync(waSync) {
  if (state.chatThread) state.chatThread.waSync = waSync;
  render();
}

/** Opens the sheet with the bridge's WhatsApp groups. */
export async function openWaSheet() {
  waSheet.value = { groups: [], busy: false, error: "" };
  try {
    const { groups } = await api("/api/wa/groups");
    waSheet.value = { groups, busy: false, error: "" };
  } catch (error) {
    if (error.status !== 401) waSheet.value = { groups: [], busy: false, error: WA_FAILED };
  }
}

export function closeWaSheet() {
  waSheet.value = null;
}

/** Proposes syncing this event chat with a WhatsApp group. */
export async function proposeWa(waGroupId) {
  const thread = state.chatThread;
  const kind = eventKind(thread);
  if (!kind || waSheet.value?.busy) return;
  waSheet.value = { ...waSheet.value, busy: true, error: "" };
  try {
    const result = await api(`/api/${kind}/${encodeURIComponent(thread.refId)}/chat/wa-link`, { method: "POST", body: { waGroupId } });
    waSheet.value = null;
    applySync(result.waSync);
  } catch (error) {
    if (error.status !== 401) waSheet.value = { ...waSheet.value, busy: false, error: error.message || WA_FAILED };
  }
}

async function post(path, body) {
  try {
    applySync((await api(path, { method: "POST", body })).waSync);
  } catch (error) {
    if (error.status === 401) return;
    state.error = error.message || WA_FAILED;
    render();
  }
}

/** Sets the viewer's consent on the active link: approved, declined or revoked. */
export function setWaConsent(linkId, status) {
  return post(`/api/wa/links/${encodeURIComponent(linkId)}/consent`, { status });
}

/** Stops the active link for everyone. */
export function stopWa(linkId) {
  return post(`/api/wa/links/${encodeURIComponent(linkId)}/stop`, {});
}
