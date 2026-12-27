import crypto from "node:crypto";
import { accessThread, all, ChatError, chatAudience, one, type Access, type ChatDeps, type ChatRow } from "./chat.js";

type LinkRow = {
  id: string;
  chat_id: string;
  wa_group_id: string;
  wa_group_name: string;
  requested_by: string;
  status: string;
  created_at: number;
};

const CONSENTS = new Set(["approved", "declined", "revoked"]);

function openLink(deps: ChatDeps, chatId: string): LinkRow | undefined {
  return one<LinkRow>(deps.db, "SELECT * FROM wa_links WHERE chat_id = ? AND status != 'stopped'", chatId);
}

function hasGroups(deps: ChatDeps): boolean {
  return one(deps.db, "SELECT 1 AS x FROM wa_groups LIMIT 1") !== undefined;
}

/** The WhatsApp sync state of an event chat for one viewer, or null for DMs and circle chats. */
export function waSyncState(deps: ChatDeps, chat: ChatRow, userId: string) {
  if (chat.kind !== "social" && chat.kind !== "plan") return null;
  const link = openLink(deps, chat.id);
  const hasWaGroups = hasGroups(deps);
  if (!link) return { link: null, hasWaGroups };
  const consents = all<{ user_id: string; status: string; name: string }>(
    deps.db,
    `SELECT c.user_id, c.status, u.name FROM wa_consents c JOIN users u ON u.id = c.user_id
     WHERE c.link_id = ? ORDER BY c.decided_at ASC, u.name ASC`,
    link.id,
  );
  const mine = consents.find((row) => row.user_id === userId);
  const proposer = one<{ name: string }>(deps.db, "SELECT name FROM users WHERE id = ?", link.requested_by);
  return {
    link: {
      id: link.id,
      waGroupId: link.wa_group_id,
      waGroupName: link.wa_group_name,
      requestedBy: link.requested_by,
      requestedByName: proposer?.name ?? "",
      status: link.status,
      myConsent: mine?.status ?? null,
      approvedUsers: consents.filter((row) => row.status === "approved").map((row) => ({ id: row.user_id, name: row.name })),
    },
    hasWaGroups,
  };
}

function groupList(deps: ChatDeps) {
  return all<{ wa_group_id: string; name: string }>(deps.db, "SELECT wa_group_id, name FROM wa_groups ORDER BY name COLLATE NOCASE ASC").map((row) => ({
    id: row.wa_group_id,
    name: row.name,
  }));
}

function eventAccess(deps: ChatDeps, userId: string, kind: "social" | "plan", refId: string, circle: string | null): Access {
  const access = accessThread(deps, userId, kind, refId, true, circle);
  if (!chatAudience(deps.db, access.chat).some((member) => member.id === userId)) throw new ChatError(403, "You're not in this chat.");
  return access;
}

function propose(deps: ChatDeps, userId: string, kind: "social" | "plan", refId: string, circle: string | null, rawGroup: unknown) {
  const access = eventAccess(deps, userId, kind, refId, circle);
  const group = typeof rawGroup === "string" ? one<{ name: string }>(deps.db, "SELECT name FROM wa_groups WHERE wa_group_id = ?", rawGroup) : undefined;
  if (!group) throw new ChatError(404, "That WhatsApp group isn't available.");
  if (openLink(deps, access.chat.id)) throw new ChatError(409, "This chat already has a WhatsApp sync.");
  const now = deps.now();
  const id = crypto.randomUUID();
  deps.db.prepare("INSERT INTO wa_links (id, chat_id, wa_group_id, wa_group_name, requested_by, status, created_at) VALUES (?, ?, ?, ?, ?, 'active', ?)").run(id, access.chat.id, rawGroup as string, group.name, userId, now);
  deps.db.prepare("INSERT INTO wa_consents (link_id, user_id, status, decided_at) VALUES (?, ?, 'approved', ?)").run(id, userId, now);
  return waSyncState(deps, access.chat, userId);
}

/** Loads an open link and checks the caller is in its event chat. */
function linkAccess(deps: ChatDeps, userId: string, linkId: string): { link: LinkRow; chat: ChatRow } {
  const link = one<LinkRow>(deps.db, "SELECT * FROM wa_links WHERE id = ? AND status != 'stopped'", linkId);
  const chat = link ? one<ChatRow>(deps.db, "SELECT * FROM chats WHERE id = ?", link.chat_id) : undefined;
  if (!link || !chat || (chat.kind !== "social" && chat.kind !== "plan")) throw new ChatError(404, "No WhatsApp sync here.");
  eventAccess(deps, userId, chat.kind, chat.ref_id, chat.circle_id);
  return { link, chat };
}

function consent(deps: ChatDeps, userId: string, linkId: string, status: unknown) {
  if (typeof status !== "string" || !CONSENTS.has(status)) throw new ChatError(400, "Pick approved, declined or revoked.");
  const { link, chat } = linkAccess(deps, userId, linkId);
  deps.db
    .prepare(
      `INSERT INTO wa_consents (link_id, user_id, status, decided_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (link_id, user_id) DO UPDATE SET status = excluded.status, decided_at = excluded.decided_at`,
    )
    .run(link.id, userId, status, deps.now());
  return waSyncState(deps, chat, userId);
}

function stop(deps: ChatDeps, userId: string, linkId: string) {
  const { link, chat } = linkAccess(deps, userId, linkId);
  deps.db.prepare("UPDATE wa_links SET status = 'stopped', stopped_at = ?, stopped_by = ? WHERE id = ?").run(deps.now(), userId, link.id);
  return waSyncState(deps, chat, userId);
}

/** Routes for linking event chats to WhatsApp groups. Null when the path is not one of ours. */
export function routeWaSync(
  deps: ChatDeps,
  user: { id: string },
  method: string,
  pathname: string,
  body: Record<string, unknown>,
  requestedCircle: string | null,
): { status: number; body: unknown } | null {
  if (method === "GET" && pathname === "/api/wa/groups") return { status: 200, body: { groups: groupList(deps) } };
  const link = /^\/api\/(socials|plans)\/([^/]+)\/chat\/wa-link$/.exec(pathname);
  if (link && method === "POST") {
    const kind = link[1] === "socials" ? "social" : "plan";
    return { status: 201, body: { waSync: propose(deps, user.id, kind, decodeURIComponent(link[2]), requestedCircle, body.waGroupId) } };
  }
  const act = /^\/api\/wa\/links\/([^/]+)\/(consent|stop)$/.exec(pathname);
  if (act && method === "POST") {
    const id = decodeURIComponent(act[1]);
    return { status: 200, body: { waSync: act[2] === "consent" ? consent(deps, user.id, id, body.status) : stop(deps, user.id, id) } };
  }
  return null;
}
