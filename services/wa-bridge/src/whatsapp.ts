import fs from "node:fs/promises";
import makeWASocket, { DisconnectReason, fetchLatestBaileysVersion, useMultiFileAuthState } from "baileys";
import pino from "pino";
import QRCode from "qrcode";
import qrcode from "qrcode-terminal";
import type { Group } from "./api.ts";
import { closeInfo, closeLine, pairingHint } from "./close.ts";
import type { LogLevel } from "./config.ts";

export type WhatsApp = {
  ready: Promise<void>;
  send(groupJid: string, text: string): Promise<string>;
  listGroups(): Promise<Group[]>;
  close(): void;
};

type Sock = ReturnType<typeof makeWASocket>;

/** Connects to WhatsApp as a linked device, reconnecting unless logged out. Incoming messages are ignored. */
export async function startWhatsApp(opts: { authDir: string; pairPhone: string | null; logLevel: LogLevel; qrFile: string; log: (msg: string) => void }): Promise<WhatsApp> {
  const { state, saveCreds } = await useMultiFileAuthState(opts.authDir);
  const { version } = await fetchLatestBaileysVersion();
  let sock: Sock;
  let closed = false;
  let everConnected = false;
  let pairingAsked = false;
  let qrLogged = false;
  let markReady: () => void = () => {};
  let markFailed: (err: Error) => void = () => {};
  const ready = new Promise<void>((resolve, reject) => {
    markReady = resolve;
    markFailed = reject;
  });
  ready.catch(() => {});

  const connect = (): void => {
    pairingAsked = false;
    sock = makeWASocket({ version, auth: state, logger: pino({ level: opts.logLevel }), printQRInTerminal: false, syncFullHistory: false, markOnlineOnConnect: false });
    sock.ev.on("creds.update", saveCreds);
    sock.ev.on("connection.update", (u) => {
      if (u.isNewLogin !== undefined || u.receivedPendingNotifications !== undefined) {
        opts.log(`whatsapp update (isNewLogin ${u.isNewLogin}, receivedPendingNotifications ${u.receivedPendingNotifications})`);
      }
      if (u.qr) showLink(sock, u.qr, opts, () => (pairingAsked ? true : (pairingAsked = true, false)), () => (qrLogged ? false : (qrLogged = true)));
      if (u.connection === "open") {
        everConnected = true;
        opts.log("whatsapp connected");
        if (!opts.pairPhone) fs.rm(opts.qrFile, { force: true }).catch(() => {});
        markReady();
      } else if (u.connection === "close") onClose(u.lastDisconnect?.error);
    });
  };

  const onClose = (err: unknown): void => {
    const info = closeInfo(err);
    if (closed) return;
    opts.log(closeLine(info));
    const hint = pairingHint(info.code, everConnected);
    if (hint) opts.log(hint);
    if (info.code === DisconnectReason.loggedOut) {
      markFailed(new Error(hint ?? "logged out of WhatsApp: delete the auth dir and link again"));
      return;
    }
    setTimeout(connect, info.code === DisconnectReason.restartRequired ? 0 : 3000);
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

/** Shows the QR code (terminal and PNG file), or asks for a pairing code when a phone number is configured. */
function showLink(sock: Sock, qr: string, opts: { pairPhone: string | null; qrFile: string; log: (msg: string) => void }, alreadyAsked: () => boolean, firstQr: () => boolean): void {
  if (!opts.pairPhone) {
    qrcode.generate(qr, { small: true });
    QRCode.toFile(opts.qrFile, qr, { width: 512 })
      .then(() => firstQr() && opts.log(`link QR saved to ${opts.qrFile}`))
      .catch((err) => opts.log(`could not write QR file: ${err instanceof Error ? err.message : err}`));
    return;
  }
  if (alreadyAsked()) return;
  sock
    .requestPairingCode(opts.pairPhone)
    .then((code) => opts.log(`pairing code: ${code} (WhatsApp > Linked devices > Link with phone number)`))
    .catch((err) => opts.log(`pairing code request failed: ${err instanceof Error ? err.message : err}`));
}
