export const RESTART_REQUIRED = 515;
const LOGGED_OUT = 401;
const STREAM_ERROR = 516;

export type CloseInfo = { code: number | undefined; message: string; data: string };

/** Pulls the status code, message and error data out of a Baileys close error. */
export function closeInfo(err: unknown): CloseInfo {
  const e = err as { output?: { statusCode?: number }; message?: string; data?: unknown } | undefined;
  let data = "";
  if (e?.data !== undefined && e.data !== null) {
    try {
      data = typeof e.data === "string" ? e.data : JSON.stringify(e.data);
    } catch {
      data = String(e.data);
    }
  }
  return { code: e?.output?.statusCode, message: e?.message ?? "", data };
}

/** One log line for a closed connection, with code, message and error data. */
export function closeLine(info: CloseInfo): string {
  const code = info.code ?? "unknown";
  const detail = [info.message, info.data].filter(Boolean).join(", ");
  if (info.code === RESTART_REQUIRED) return `whatsapp asked for a restart (code ${code}${detail ? `, ${detail}` : ""}), reconnecting`;
  return `whatsapp closed (code ${code}${detail ? `, ${detail}` : ""})`;
}

/** The pairing-rejected hint when a 401 or 516 close arrives before the socket ever connected. */
export function pairingHint(code: number | undefined, wasConnected: boolean): string | null {
  if (wasConnected || (code !== LOGGED_OUT && code !== STREAM_ERROR)) return null;
  return `pairing rejected by WhatsApp (code ${code}). WhatsApp Business accounts are affected by Baileys #2935; delete the auth dir, wait, and retry with QR or a normal WhatsApp account`;
}
