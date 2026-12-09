import { matchPath, sendJson } from "../lib/http.js";
import type { AuthedRouteContext } from "../lib/context.js";
import { parseId } from "../lib/validate.js";
import { createPoll, votePoll } from "./availability-poll.js";
import { requireCircle } from "./circles.js";

/** POST /api/circles/:id/availability-polls and PUT /api/availability-polls/:id/votes. Open polls ride along on GET /api/plans. */
export async function handleAvailabilityPollRoutes(ctx: AuthedRouteContext): Promise<boolean> {
  const { res, deps, method, pathname, body, me } = ctx;
  const create = matchPath(pathname, /^\/api\/circles\/([^/]+)\/availability-polls$/);
  if (create && method === "POST") {
    const circle = requireCircle(deps, me.id, parseId(create[1]));
    sendJson(res, 201, { poll: await createPoll(deps, me, circle, body) });
    return true;
  }
  const votes = matchPath(pathname, /^\/api\/availability-polls\/([^/]+)\/votes$/);
  if (votes && method === "PUT") {
    sendJson(res, 200, { poll: votePoll(deps, me, votes[1], body) });
    return true;
  }
  return false;
}
