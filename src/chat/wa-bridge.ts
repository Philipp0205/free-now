import { adminTokensMatch, bearerToken } from "../admin/admin-query.js";
import type { RouteContext } from "../lib/context.js";
import { sendJson } from "../lib/http.js";
import { withTx } from "../db.js";
import { ackWhatsApp, claimWhatsApp } from "./wa-outbox.js";

const CLAIM_DEFAULT = 10;
const CLAIM_MAX = 50;

/** The bridge-only WhatsApp routes. Hidden (404) unless the caller sends the right WA_BRIDGE_TOKEN. */
export async function handleWaBridgeRoutes(ctx: RouteContext): Promise<boolean> {
  const { req, res, deps, method, pathname, body } = ctx;
  if (!pathname.startsWith("/api/wa/bridge/")) return false;
  const expected = deps.config.waBridgeToken;
  const given = bearerToken(req.headers.authorization);
  if (!expected || !given || !adminTokensMatch(given, expected)) {
    sendJson(res, 404, { error: "not found" });
    return true;
  }
  const route = method === "POST" ? pathname.slice("/api/wa/bridge/".length) : "";
  if (route === "groups") sendJson(res, ...syncGroups(ctx, body.groups));
  else if (route === "claim") sendJson(res, 200, { jobs: claimWhatsApp(deps, claimLimit(body.limit)) });
  else if (route === "ack") sendJson(res, ...ack(ctx, body));
  else sendJson(res, 404, { error: "not found" });
  return true;
}

function claimLimit(raw: unknown): number {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return CLAIM_DEFAULT;
  return Math.min(CLAIM_MAX, Math.max(1, Math.floor(raw)));
}

/** Replaces the known WhatsApp groups with the bridge's current list. */
function syncGroups({ deps }: RouteContext, raw: unknown): [number, unknown] {
  if (!Array.isArray(raw)) return [400, { error: "groups must be a list" }];
  const groups = new Map<string, string>();
  for (const item of raw as Array<{ id?: unknown; name?: unknown }>) {
    if (typeof item?.id !== "string" || !item.id || typeof item.name !== "string") return [400, { error: "each group needs an id and a name" }];
    groups.set(item.id, item.name);
  }
  const now = deps.now();
  withTx(deps.db, () => {
    const keep = [...groups.keys()];
    const stale = (deps.db.prepare("SELECT wa_group_id FROM wa_groups").all() as Array<{ wa_group_id: string }>).filter((row) => !groups.has(row.wa_group_id));
    for (const row of stale) deps.db.prepare("DELETE FROM wa_groups WHERE wa_group_id = ?").run(row.wa_group_id);
    for (const id of keep) {
      deps.db
        .prepare("INSERT INTO wa_groups (wa_group_id, name, updated_at) VALUES (?, ?, ?) ON CONFLICT (wa_group_id) DO UPDATE SET name = excluded.name, updated_at = excluded.updated_at")
        .run(id, groups.get(id)!, now);
    }
  });
  return [200, { ok: true, count: groups.size }];
}

function ack({ deps }: RouteContext, body: Record<string, unknown>): [number, unknown] {
  if (typeof body.id !== "string" || typeof body.ok !== "boolean") return [400, { error: "id and ok are required" }];
  const found = ackWhatsApp(deps, {
    id: body.id,
    ok: body.ok,
    waMessageId: typeof body.waMessageId === "string" ? body.waMessageId : null,
    error: typeof body.error === "string" ? body.error.slice(0, 500) : null,
  });
  return found ? [200, { ok: true }] : [404, { error: "not found" }];
}
