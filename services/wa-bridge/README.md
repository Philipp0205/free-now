# Spontaco WhatsApp bridge

One-way bridge: it sends Spontaco chat messages into linked WhatsApp groups. It runs on its own VPS as a linked device of a dedicated Spontaco WhatsApp number. It never reads or forwards WhatsApp messages.

It talks to the app only through `/api/wa/bridge/*`, authenticated with `WA_BRIDGE_TOKEN`.

## Setup

```sh
cd services/wa-bridge
npm ci
```

Needs Node 22.5 or newer. Set the same `WA_BRIDGE_TOKEN` (at least 32 characters) on the app and on the bridge.

## Environment

| Variable | Default | Meaning |
| --- | --- | --- |
| `SPONTACO_URL` | required | https base URL of the app (http only for localhost) |
| `WA_BRIDGE_TOKEN` | required | shared secret, at least 32 characters |
| `WA_AUTH_DIR` | `./auth` | where WhatsApp credentials are stored |
| `WA_POLL_MS` | `5000` | how often to claim and send queued messages |
| `WA_GROUPS_MS` | `300000` | how often to resync the group list |
| `WA_PAIR_PHONE` | unset | phone number with country code; request a pairing code instead of a QR |
| `WA_LOG_LEVEL` | `warn` | Baileys log level: trace, debug, info, warn, error, fatal, silent |
| `WA_QR_FILE` | `link-qr.png` next to `WA_AUTH_DIR` | where the QR is also written as a PNG (QR mode only) |

## First link

Run `npm start` in a terminal. Either scan the QR code (WhatsApp > Linked devices > Link a device), or set `WA_PAIR_PHONE` and enter the printed pairing code (Link with phone number instead). In QR mode the QR is also saved as a PNG (`WA_QR_FILE`, path logged) so you can send the image to the phone owner; it is deleted once the link opens. After linking, the credentials are saved in `WA_AUTH_DIR` and later starts reconnect on their own. If WhatsApp logs the device out, delete the auth dir and link again.

Every close is logged with its code and message (for example `whatsapp closed (code 516, ...)`). Raise `WA_LOG_LEVEL` to `debug` to see more.

### WhatsApp Business caveat

Linking a WhatsApp Business (Android) account can fail: the phone shows "Couldn't link device" and the bridge sees a 516 stream error or a 401 right after pairing. This is Baileys issue [#2935](https://github.com/WhiskeySockets/Baileys/issues/2935). Delete the auth dir, wait, and retry with QR, or use a normal WhatsApp account.

## Credentials

The auth dir holds the WhatsApp session keys. Keep it private (`chmod 700`), back it up carefully and never commit it. `.gitignore` already excludes `auth/` and `.env`.

## systemd

`/etc/systemd/system/spontaco-wa-bridge.service`:

```ini
[Unit]
Description=Spontaco WhatsApp bridge
After=network-online.target
Wants=network-online.target

[Service]
WorkingDirectory=/opt/spontaco/services/wa-bridge
EnvironmentFile=/etc/spontaco-wa-bridge.env
ExecStart=/usr/bin/npm start
Restart=always
RestartSec=5
User=spontaco

[Install]
WantedBy=multi-user.target
```

Put the variables in `/etc/spontaco-wa-bridge.env` (`chmod 600`), then `systemctl enable --now spontaco-wa-bridge`. Do the first link in a terminal before enabling the unit.
