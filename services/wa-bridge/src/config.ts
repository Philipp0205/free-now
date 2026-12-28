import path from "node:path";

export type Config = {
  url: string;
  token: string;
  authDir: string;
  pollMs: number;
  groupsMs: number;
  pairPhone: string | null;
  logLevel: LogLevel;
  qrFile: string;
};

const LOG_LEVELS = ["trace", "debug", "info", "warn", "error", "fatal", "silent"] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

function logLevel(raw: string | undefined): LogLevel {
  if (raw === undefined || raw === "") return "warn";
  const found = LOG_LEVELS.find((l) => l === raw);
  if (!found) throw new Error(`WA_LOG_LEVEL must be one of: ${LOG_LEVELS.join(", ")}`);
  return found;
}

function positiveInt(raw: string | undefined, fallback: number, name: string): number {
  if (raw === undefined || raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1000) throw new Error(`${name} must be a whole number of milliseconds, at least 1000`);
  return n;
}

function baseUrl(raw: string | undefined): string {
  if (!raw) throw new Error("SPONTACO_URL is required");
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("SPONTACO_URL is not a valid URL");
  }
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]";
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) throw new Error("SPONTACO_URL must be https (http is allowed only for localhost)");
  return url.origin + url.pathname.replace(/\/+$/, "");
}

/** Reads and validates the bridge settings from the environment. Throws a clear message on bad config. */
export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const token = env.WA_BRIDGE_TOKEN ?? "";
  if (token.length < 32) throw new Error("WA_BRIDGE_TOKEN is required and must be at least 32 characters");
  const phone = (env.WA_PAIR_PHONE ?? "").replace(/\D/g, "");
  const authDir = env.WA_AUTH_DIR || "./auth";
  return {
    url: baseUrl(env.SPONTACO_URL),
    token,
    authDir,
    pollMs: positiveInt(env.WA_POLL_MS, 5000, "WA_POLL_MS"),
    groupsMs: positiveInt(env.WA_GROUPS_MS, 300000, "WA_GROUPS_MS"),
    pairPhone: phone || null,
    logLevel: logLevel(env.WA_LOG_LEVEL),
    qrFile: env.WA_QR_FILE || path.join(authDir, "..", "link-qr.png"),
  };
}
