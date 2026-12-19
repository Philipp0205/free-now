import {
  clearPlanProposals,
  deletePlanProposal,
  getCircleById,
  getPlan,
  getPlanProposal,
  getPlanReply,
  planInCircle,
  setPlanProposal,
  type PlanRow,
  type UserRow,
} from "../db.js";
import { recordEventLine } from "../chat/chat.js";
import { HttpError } from "../lib/http.js";
import { isoDate, shortDate } from "../lib/time.js";
import { parseId, readClock } from "../lib/validate.js";
import { notifyUsers } from "../push/notify.js";
import type { AppDeps } from "../app.js";
import { requireCircle } from "./circles.js";
import { assertEventHost, editPlan } from "./events.js";
import { planPayload } from "./payload.js";
import { isOpenPlan } from "./plan-share.js";
import { assertPlanClock, readPlanDate } from "./plans.js";
import { canSeeEvent } from "./visibility.js";

const NOTE_MAX = 140;

function planFor(deps: AppDeps, user: UserRow, rawId: string, requested: string | null): PlanRow {
  const circle = requireCircle(deps, user.id, requested);
  const plan = getPlan(deps.db, parseId(rawId));
  if (!plan || !planInCircle(deps.db, plan.id, circle.id) || !canSeeEvent(deps.db, "plan", plan, user.id)) throw new HttpError(404, "plan not found");
  return plan;
}

const whenText = (date: string, time: string | null, today: string) => `${shortDate(date, today)}${time ? ` · ${time}` : ""}`;

/** A guest suggests another day (and maybe a time) for the host to accept or dismiss. One per person, newest wins. */
export async function proposePlanDate(deps: AppDeps, user: UserRow, rawId: string, body: Record<string, unknown>, requested: string | null = null) {
  const plan = planFor(deps, user, rawId, requested);
  const now = deps.now();
  const today = isoDate(now, deps.config.tz);
  if (!isOpenPlan(plan, today, now)) throw new HttpError(410, "That plan has ended.");
  if (plan.creator_id === user.id) throw new HttpError(400, "you made this plan");
  const block = getPlanReply(deps.db, plan.id, user.id);
  if (block?.blocked) throw new HttpError(403, `${block.removed_by?.trim() || "Someone"} removed you from this.`);
  const forDate = readPlanDate(body.date, today);
  const time = readClock(body.time);
  assertPlanClock(forDate, time, now, deps.config.tz);
  const note = typeof body.note === "string" ? body.note.trim() : "";
  if (note.length > NOTE_MAX) throw new HttpError(400, `note is too long (${NOTE_MAX})`);
  if (forDate === plan.for_date && (time === null || time === plan.at_time)) throw new HttpError(400, "That is already the plan.");
  setPlanProposal(deps.db, plan.id, user.id, forDate, time, note, now);
  const when = whenText(forDate, time, today);
  recordEventLine(deps.db, {
    circleId: plan.circle_id,
    kind: "plan",
    refId: plan.id,
    hostId: plan.creator_id,
    title: plan.note,
    actorId: user.id,
    text: `${user.name} proposed ${when}`,
    now,
  });
  await notifyUsers(deps.db, deps.push, now, [
    {
      userId: plan.creator_id,
      title: "New date proposed",
      body: `${user.name} proposed ${when} for ${plan.note}`,
      kind: "plan-proposal",
      refId: plan.id,
      tag: `plan-proposal:${plan.id}:${user.id}`,
      url: `/?plan=${plan.id}`,
    },
  ], getCircleById(deps.db, plan.circle_id));
  return planPayload(deps.db, plan, today, user.id, now);
}

/** Moves the plan through the normal edit (same checks and "moved to" push), then clears every pending proposal. */
export async function acceptProposal(deps: AppDeps, user: UserRow, rawId: string, rawUserId: string, requested: string | null = null) {
  const plan = planFor(deps, user, rawId, requested);
  assertEventHost(deps, user, plan.circle_id, plan.creator_id);
  const proposal = getPlanProposal(deps.db, plan.id, parseId(rawUserId));
  if (!proposal) throw new HttpError(404, "proposal not found");
  const edit = { date: proposal.for_date, ...(proposal.at_time ? { time: proposal.at_time } : {}) };
  const moved = await editPlan(deps, user, plan.id, edit, requested);
  clearPlanProposals(deps.db, plan.id);
  return { ...moved, proposals: [] };
}

/** Drops one proposal and tells the proposer the date stays. */
export async function dismissProposal(deps: AppDeps, user: UserRow, rawId: string, rawUserId: string, requested: string | null = null) {
  const plan = planFor(deps, user, rawId, requested);
  assertEventHost(deps, user, plan.circle_id, plan.creator_id);
  const proposerId = parseId(rawUserId);
  if (!getPlanProposal(deps.db, plan.id, proposerId)) throw new HttpError(404, "proposal not found");
  deletePlanProposal(deps.db, plan.id, proposerId);
  const now = deps.now();
  const today = isoDate(now, deps.config.tz);
  await notifyUsers(deps.db, deps.push, now, [
    {
      userId: proposerId,
      title: "Date kept",
      body: `${user.name} kept ${plan.note} on ${whenText(plan.for_date, plan.at_time, today)}`,
      kind: "plan-proposal",
      refId: plan.id,
      tag: `plan-proposal:${plan.id}:${proposerId}`,
      url: `/?plan=${plan.id}`,
    },
  ], getCircleById(deps.db, plan.circle_id));
  return planPayload(deps.db, plan, today, user.id, now);
}
