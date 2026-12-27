import { routeChat } from "./chat.js";
import { routeTopics } from "./topics.js";
import { routeWaSync } from "./wa-sync.js";
import { cleanAppVersion } from "../admin/feedback.js";
import type { AuthedRouteContext } from "../lib/context.js";
import { clientKey } from "../lib/client-key.js";
import { sendEmpty, sendJson, HttpError } from "../lib/http.js";
import { removeLine } from "./sponti.js";

export async function handleChatRoutes(ctx: AuthedRouteContext): Promise<boolean> {
  const { req, res, deps, limits, method, pathname, body, requested, me } = ctx;
  const line = /^\/api\/sponti\/([^/]+)$/.exec(pathname);
  if (line && method === "DELETE") {
    // Only the author can remove a line, and only while in its circle; anything else looks like a missing line.
    if (!removeLine(deps.db, me.id, decodeURIComponent(line[1]))) throw new HttpError(404, "not found");
    sendEmpty(res, 204);
    return true;
  }
  // A @Goblin mention files feedback, so it shares the feedback form's limiter and version label.
  const ask = { appVersion: cleanAppVersion(body.appVersion), allow: () => limits.feedback.hit(clientKey(req), deps.now()) };
  const chat = routeWaSync(deps, me, method, pathname, body, requested) ?? (await routeTopics(deps, me, method, pathname, body, requested)) ?? (await routeChat(deps, me, method, pathname, body, requested, ask));
  if (chat) {
    if (chat.body == null) sendEmpty(res, chat.status);
    else sendJson(res, chat.status, chat.body);
    return true;
  }
  return false;
}
