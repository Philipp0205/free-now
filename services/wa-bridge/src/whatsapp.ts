import makeWASocket, { DisconnectReason, fetchLatestBaileysVersion, useMultiFileAuthState } from "baileys";
import qrcode from "qrcode-terminal";
import type { Group } from "./api.ts";

export type WhatsApp = {
  ready: Promise<void>;
  send(groupJid: string, text: string): Promise<string>;
  listGroups(): Promise<Group[]>;
  close(): void;
};

type Sock = ReturnType<typeof makeWASocket>;

/** Connects to WhatsApp as a linked device, reconnecting unless logged out. Incoming messages are ignored. */
export async function startWhatsApp(opts: { authDir: string; pairPhone: string | null; log: (msg: string) => void }): Promise<WhatsApp> {
  const { state, saveCreds } = await useMultiFileAuthState(opts.authDir);
  const { version } = await fetchLatestBaileysVersion();
  let sock: Sock;
  let closed = false;
  let markReady: () => void = () => {};
  let markFailed: (err: Error) => void = () => {};
  const ready = new Promise<void>((resolve, reject) => {
    markReady = resolve;
    markFailed = reject;
  });
  ready.catch(() => {});

  const connect = (): void => {
    sock = makeWASocket({ version, auth: state, printQRInTerminal: false, syncFullHistory: false, markOnlineOnConnect: false });
    sock.ev.on("creds.update", saveCreds);
    sock.ev.on("connection.update", (u) => {
      if (u.qr) showLink(sock, u.qr, opts, () => (pairingAsked ? true : (pairingAsked = true, false)));
      if (u.connection === "open") {
        opts.log("whatsapp connected");
        markReady();
      } else if (u.connection === "close") onClose(u.lastDisconnect?.error);
    });
  };

  let pairingAsked = false;

  const onClose = (err: unknown): void => {
    const code = (err as { output?: { statusCode?: number } } | undefined)?.output?.statusCode;
    if (closed) return;
    if (code === DisconnectReason.loggedOut) {
      markFailed(new Error("logged out of WhatsApp: delete the auth dir and link again"));
      return;
    }
    opts.log(`whatsapp closed (code ${code ?? "unknown"}), reconnecting`);
    setTimeout(connect, 3000);
  };

  connect();
  return {
    ready,
    async send(groupJid, text) {
      const sent = await sock.sendMessage(groupJid, { text });
      if (!sent?.key.id) throw new Error("WhatsApp returned no message id");
      return sent.key.id;
    },
    async listGroups() {
      const all = await sock.groupFetchAllParticipating();
      return Object.values(all).map((g) => ({ id: g.id, name: g.subject }));
    },
    close() {
      closed = true;
      sock.end(undefined);
    },
  };
}

/** Shows the QR code, or asks for a pairing code when a phone number is configured. */
function showLink(sock: Sock, qr: string, opts: { pairPhone: string | null; log: (msg: string) => void }, alreadyAsked: () => boolean): void {
  if (!opts.pairPhone) {
    qrcode.generate(qr, { small: true });
    return;
  }
  if (alreadyAsked()) return;
  sock
    .requestPairingCode(opts.pairPhone)
    .then((code) => opts.log(`pairing code: ${code} (WhatsApp > Linked devices > Link with phone number)`))
    .catch((err) => opts.log(`pairing code request failed: ${err instanceof Error ? err.message : err}`));
}
