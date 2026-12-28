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

/** Adds a "<name> <text>" system line by the person who toggled sync. It is never queued to WhatsApp. */
function systemLine(deps: ChatDeps, chatId: string, userId: string, text: string): void {
  const user = one<{ name: string }>(deps.db, "SELECT name FROM users WHERE id = ?", userId);
  deps.db
    .prepare("INSERT INTO messages (id, chat_id, user_id, body, kind, created_at) VALUES (?, ?, ?, ?, 'system', ?)")
    .run(crypto.randomUUID(), chatId, userId, `${user?.name ?? ""} ${text}`, deps.now());
}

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
  const proposer = one<{ name: string }>(deps.db, "SELECT name FROM users WHERE id = ?", link.requested_by);
  return {
    link: {
      id: link.id,
      waGroupId: link.wa_group_id,
      waGroupName: link.wa_group_name,
      requestedBy: link.requested_by,
      requestedByName: proposer?.name ?? "",
      status: link.status,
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
  systemLine(deps, access.chat.id, userId, `turned on WhatsApp sync with ${group.name}`);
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

function stop(deps: ChatDeps, userId: string, linkId: string) {
  const { link, chat } = linkAccess(deps, userId, linkId);
  deps.db.prepare("UPDATE wa_links SET status = 'stopped', stopped_at = ?, stopped_by = ? WHERE id = ?").run(deps.now(), userId, link.id);
  systemLine(deps, chat.id, userId, "turned off WhatsApp sync");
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
  const act = /^\/api\/wa\/links\/([^/]+)\/stop$/.exec(pathname);
  if (act && method === "POST") return { status: 200, body: { waSync: stop(deps, user.id, decodeURIComponent(act[1])) } };
  return null;
}
