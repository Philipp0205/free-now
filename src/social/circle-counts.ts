/*
 * Step 0 (how a plan shared with several circles works today):
 * one plans row (home plans.circle_id), extra links in plan_circles, ONE plan_joins list keyed by
 * (plan_id, user_id) and ONE chat that lives under the home circle. There is no copy per circle, so
 * grouping joiners by circle is just a read-time grouping on the server. Socials are one circle only.
 *
 * Rules: only people who are In (host, or a coming/join/in reply) count. A person is counted once,
 * under the first linked circle (home first, then link order) that both they and the viewer belong
 * to. Anyone the viewer cannot place under a circle they are in goes under "others". Circles the
 * viewer is not in are never named and never counted.
 */

export type CircleCount = { id: string | null; name: string; count: number };

export type CircleCountInput = {
  /** Linked circles in listPlanCircleIds order: home first, then added_at, then circle_id. */
  linked: Array<{ id: string; name: string }>;
  /** Ids of the circles the viewer belongs to. */
  viewerCircleIds: Iterable<string>;
  hostId: string;
  hostGuests?: number;
  /** plan_joins rows (not blocked). */
  joins: Array<{ id: string; reply: string | null; guests?: number }>;
  /** For each user, the ids of linked circles they belong to. Missing means none. */
  memberOf: Map<string, Iterable<string>>;
};

export const OTHERS_NAME = "others";

function isIn(reply: string | null): boolean {
  return reply == null || reply === "coming" || reply === "join" || reply === "in";
}

/** Host plus everyone who is In, once each. */
function joinerIds(input: CircleCountInput): string[] {
  const ids = new Set<string>([input.hostId]);
  for (const join of input.joins) if (isIn(join.reply)) ids.add(join.id);
  return [...ids];
}

/** Joiners grouped by circle for this viewer. Empty when the plan has fewer than 2 circles. */
export function groupJoinedByCircle(input: CircleCountInput): CircleCount[] {
  if (input.linked.length < 2) return [];
  const viewer = new Set(input.viewerCircleIds);
  const shown = input.linked.filter((circle) => viewer.has(circle.id));
  const counts = new Map<string, number>();
  const guests = new Map(input.joins.filter((join) => isIn(join.reply) && join.id !== input.hostId).map((join) => [join.id, join.guests ?? 0]));
  guests.set(input.hostId, input.hostGuests ?? 0);
  let others = 0;
  for (const id of joinerIds(input)) {
    const theirs = new Set(input.memberOf.get(id) ?? []);
    const home = shown.find((circle) => theirs.has(circle.id));
    const count = 1 + (guests.get(id) ?? 0);
    if (!home) others += count;
    else counts.set(home.id, (counts.get(home.id) ?? 0) + count);
  }
  const groups: CircleCount[] = shown
    .filter((circle) => (counts.get(circle.id) ?? 0) > 0)
    .map((circle) => ({ id: circle.id, name: circle.name, count: counts.get(circle.id) ?? 0 }));
  if (others > 0) groups.push({ id: null, name: OTHERS_NAME, count: others });
  return groups;
}
