import type { AppDeps } from "../app.js";
import { muteEvent, recordEventLine } from "../chat/chat.js";
import {
  type CircleRow,
  type EventKind,
  type PlanRow,
  type SocialRow,
  type UserRow,
  listEventPaid,
  addSocialJoin,
  blockPlanGuest,
  blockSocialGuest,
  finishPlan,
  finishSocial,
  getCircleById,
  getPlan,
  getPlanReply,
  getSocial,
  getSocialReply,
  hasSocialJoin,
  isCircleAdmin,
  linkPlanCircle,
  listCirclesForUser,
  listMembers,
  listPlanAudience,
  listPlanCircleIds,
  listPlanJoins,
  listSocialJoins,
  patchPlanDetails,
  setPlanCategory,
  setPlanLink,
  patchSocialDetails,
  planCircleForUser,
  planInCircle,
  removePlanJoin,
  removeSocialJoin,
  setEventCollector,
  setEventPaid,
  setEventPrice,
  setPlanCardColor,
  unlinkPlanCircle,
  setPlanReply,
  setSocialHost,
  setPlanHost,
  setHostTransferRequest,
  getHostTransferRequest,
  deleteHostTransferRequest,
  clearHostTransferRequests,
  withTx,
} from "../db.js";
import { HttpError } from "../lib/http.js";
import { readCategory, type Category } from "./category.js";
import { readPriceCents } from "../lib/payment-url.js";
import { addDays, clockLabel, daysBetween, isoDate, shortDate } from "../lib/time.js";
import { cleanDescription, cleanEventLink, cleanNote, cleanPlace, parseId, readCardColor, readClock, readPoint, readStart } from "../lib/validate.js";
import { readEnd, readEndsOn, resolvePlanSpan, resolveSocialEnd, shiftPlanEnd, type PlanSpan } from "../lib/end-time.js";
import { rejectSocialRecurrence } from "../lib/recurrence.js";
import { audiencePlace, eventTitle, notifyUsers } from "../push/notify.js";
import { requireCircle } from "./circles.js";
import { planPayload, socialPayload } from "./payload.js";
import { canBeCollector, canSetPaid, effectiveCollectorId, goingPeople, type PayEvent } from "./payments.js";
import { assertPlanClock, newPlanNotice, readPlanDate } from "./plans.js";
import { isOpenPlan } from "./plan-share.js";
import { materializeRecurringPlans, readRecurrenceEdit } from "./recurring-plans.js";
import { canSeeEvent, readInvitees, setInvitees, visibleMembers } from "./visibility.js";

export async function joinSocial(deps: AppDeps, user: UserRow, rawId: string, requested: string | null = null) {
  const id = parseId(rawId);
  const circle = requireCircle(deps, user.id, requested);
  const social = getSocial(deps.db, id);
  if (!social || social.circle_id !== circle.id || !canSeeEvent(deps.db, "social", social, user.id)) throw new HttpError(404, "social not found");
  const now = deps.now();
  if (social.expires_at <= now) throw new HttpError(410, "that social has ended");
  if (social.creator_id === user.id) throw new HttpError(400, "you started this one");
  const socialBlock = getSocialReply(deps.db, social.id, user.id);
  if (socialBlock?.blocked) throw new HttpError(403, removedMessage(socialBlock.removed_by));
  if (!hasSocialJoin(deps.db, social.id, user.id)) {
    addSocialJoin(deps.db, social.id, user.id, now);
    await notifyUsers(deps.db, deps.push, now, [
      {
        userId: social.creator_id,
        title: eventTitle("reply"),
        body: `${user.name} is in`,
        kind: "join",
        refId: social.id,
        url: `/?chat=social:${social.id}`,
        tag: `join:${social.id}:${user.id}`,
      },
    ], circle);
  }
  const fresh = getSocial(deps.db, social.id);
  if (!fresh) throw new HttpError(500, "social missing");
  return socialPayload(deps.db, fresh, user.id, deps.now());
}

export function leaveSocial(deps: AppDeps, user: UserRow, rawId: string, requested: string | null = null) {
  const id = parseId(rawId);
  const circle = requireCircle(deps, user.id, requested);
  const social = getSocial(deps.db, id);
  if (!social || social.circle_id !== circle.id || !canSeeEvent(deps.db, "social", social, user.id)) throw new HttpError(404, "social not found");
  if (social.expires_at <= deps.now()) throw new HttpError(410, "that social has ended");
  removeSocialJoin(deps.db, social.id, user.id);
  return socialPayload(deps.db, social, user.id, deps.now());
}

export function leavePlan(deps: AppDeps, user: UserRow, rawId: string, requested: string | null = null) {
  const id = parseId(rawId);
  const circle = requireCircle(deps, user.id, requested);
  const plan = getPlan(deps.db, id);
  if (!plan || !planInCircle(deps.db, plan.id, circle.id) || !canSeeEvent(deps.db, "plan", plan, user.id)) throw new HttpError(404, "plan not found");
  removePlanJoin(deps.db, plan.id, user.id);
  const now = deps.now();
  const today = isoDate(now, deps.config.tz);
  return planPayload(deps.db, plan, today, user.id, deps.now());
}

/** Mutes or unmutes a social for the viewer. Writes the same chat_mutes row as the chat header. */
export function muteSocial(deps: AppDeps, user: UserRow, rawId: string, muted: boolean, requested: string | null = null) {
  const circle = requireCircle(deps, user.id, requested);
  const social = getSocial(deps.db, parseId(rawId));
  if (!social || social.circle_id !== circle.id || !canSeeEvent(deps.db, "social", social, user.id)) throw new HttpError(404, "social not found");
  muteEvent(deps, user.id, "social", social.id, muted, circle.id);
  return socialPayload(deps.db, social, user.id, deps.now());
}

/** Mutes or unmutes a plan for the viewer. Writes the same chat_mutes row as the chat header. */
export function mutePlan(deps: AppDeps, user: UserRow, rawId: string, muted: boolean, requested: string | null = null) {
  const circle = requireCircle(deps, user.id, requested);
  const plan = getPlan(deps.db, parseId(rawId));
  if (!plan || !planInCircle(deps.db, plan.id, circle.id) || !canSeeEvent(deps.db, "plan", plan, user.id)) throw new HttpError(404, "plan not found");
  muteEvent(deps, user.id, "plan", plan.id, muted, circle.id);
  const today = isoDate(deps.now(), deps.config.tz);
  return planPayload(deps.db, plan, today, user.id, deps.now());
}

export async function removeSocialGuest(deps: AppDeps, user: UserRow, rawSocialId: string, rawUserId: string, requested: string | null = null): Promise<void> {
  const socialId = parseId(rawSocialId);
  const guestId = parseId(rawUserId);
  const circle = requireCircle(deps, user.id, requested);
  const social = getSocial(deps.db, socialId);
  if (!social || social.circle_id !== circle.id || !canSeeEvent(deps.db, "social", social, user.id)) throw new HttpError(404, "social not found");
  if (guestId === social.creator_id) throw new HttpError(400, "you started this one");
  assertEventHost(deps, user, circle.id, social.creator_id);
  const guest = listMembers(deps.db, circle.id).find((member) => member.id === guestId);
  if (!guest) throw new HttpError(404, "member not found");
  const reply = getSocialReply(deps.db, social.id, guestId);
  const joining = Boolean(reply && !reply.blocked && (isInReply(reply.reply) || reply.reply === "maybe"));
  blockSocialGuest(deps.db, social.id, guestId, deps.now(), user.name);
  const eventName = social.note.trim() || "Free now";
  recordEventLine(deps.db, {
    circleId: circle.id,
    kind: "social",
    refId: social.id,
    hostId: social.creator_id,
    title: eventName,
    actorId: user.id,
    text: `${user.name} removed ${guest.name}`,
    now: deps.now(),
  });
  await notifyUsers(deps.db, deps.push, deps.now(), [
    {
      userId: guestId,
      title: "Removed",
      body: `${user.name} removed you from ${eventName}`,
      kind: "removed",
      joining,
      refId: social.id,
      tag: `removed:social:${social.id}:${guestId}`,
    },
  ], circle);
}

export async function removePlanGuest(deps: AppDeps, user: UserRow, rawPlanId: string, rawUserId: string, requested: string | null = null): Promise<void> {
  const planId = parseId(rawPlanId);
  const guestId = parseId(rawUserId);
  const circle = requireCircle(deps, user.id, requested);
  const plan = getPlan(deps.db, planId);
  if (!plan || !planInCircle(deps.db, plan.id, circle.id) || !canSeeEvent(deps.db, "plan", plan, user.id)) throw new HttpError(404, "plan not found");
  if (guestId === plan.creator_id) throw new HttpError(400, "you made this plan");
  assertEventHost(deps, user, plan.circle_id, plan.creator_id);
  const guest = listPlanAudience(deps.db, plan.id).find((member) => member.id === guestId);
  if (!guest) throw new HttpError(404, "member not found");
  const reply = getPlanReply(deps.db, plan.id, guestId);
  const joining = Boolean(reply && !reply.blocked && (isInReply(reply.reply) || reply.reply === "maybe"));
  blockPlanGuest(deps.db, plan.id, guestId, deps.now(), user.name);
  recordEventLine(deps.db, {
    circleId: plan.circle_id,
    kind: "plan",
    refId: plan.id,
    hostId: plan.creator_id,
    title: plan.note,
    actorId: user.id,
    text: `${user.name} removed ${guest.name}`,
    now: deps.now(),
  });
  await notifyUsers(deps.db, deps.push, deps.now(), [
    {
      userId: guestId,
      title: "Removed",
      body: `${user.name} removed you from ${plan.note}`,
      kind: "removed",
      joining,
      refId: plan.id,
      tag: `removed:plan:${plan.id}:${guestId}`,
    },
  ], planCircleForUser(deps.db, plan.id, guestId) ?? circle);
}

function removedMessage(actor: string | null | undefined): string {
  const name = actor?.trim() || "Someone";
  return `${name} removed you from this.`;
}

/** Host of the event, or an admin of its circle. */
export function assertEventHost(deps: AppDeps, user: UserRow, circleId: string, hostId: string): void {
  if (user.id === hostId || isCircleAdmin(deps.db, circleId, user.id)) return;
  throw new HttpError(403, "Only the host can do that.");
}

function assertCurrentHost(user: UserRow, hostId: string): void {
  if (user.id !== hostId) throw new HttpError(403, "Only the host can do that.");
}

function socialForHostTransfer(deps: AppDeps, user: UserRow, rawId: string, requested: string | null): SocialRow {
  const circle = requireCircle(deps, user.id, requested);
  const social = getSocial(deps.db, parseId(rawId));
  if (!social || social.circle_id !== circle.id || !canSeeEvent(deps.db, "social", social, user.id)) throw new HttpError(404, "social not found");
  if (social.expires_at <= deps.now()) throw new HttpError(410, "That social has ended.");
  return social;
}

function planForHostTransfer(deps: AppDeps, user: UserRow, rawId: string, requested: string | null): PlanRow {
  const circle = requireCircle(deps, user.id, requested);
  const plan = getPlan(deps.db, parseId(rawId));
  if (!plan || !planInCircle(deps.db, plan.id, circle.id) || !canSeeEvent(deps.db, "plan", plan, user.id)) throw new HttpError(404, "plan not found");
  if (!isOpenPlan(plan, isoDate(deps.now(), deps.config.tz), deps.now())) throw new HttpError(410, "That plan has ended.");
  return plan;
}

function joiningSocialMember(deps: AppDeps, social: SocialRow, userId: string): UserRow | undefined {
  const joined = listSocialJoins(deps.db, social.id).find((join) => join.id === userId && isInReply(join.reply));
  if (joined) return listMembers(deps.db, social.circle_id).find((member) => member.id === joined.id) as UserRow | undefined;
  return undefined;
}

function joiningPlanMember(deps: AppDeps, plan: PlanRow, userId: string): UserRow | undefined {
  const joined = listPlanJoins(deps.db, plan.id).find((join) => join.id === userId && isInReply(join.reply));
  if (joined) return listPlanAudience(deps.db, plan.id).find((member) => member.id === joined.id) as UserRow | undefined;
  return undefined;
}

export async function transferSocialHost(deps: AppDeps, user: UserRow, rawId: string, rawTargetId: string, requested: string | null = null) {
  const social = socialForHostTransfer(deps, user, rawId, requested);
  assertCurrentHost(user, social.creator_id);
  const targetId = parseId(rawTargetId);
  const target = targetId === social.creator_id ? undefined : joiningSocialMember(deps, social, targetId);
  if (!target) throw new HttpError(400, "Only people who are in can become host.");
  const now = deps.now();
  withTx(deps.db, () => {
    if (!hasSocialJoin(deps.db, social.id, social.creator_id)) addSocialJoin(deps.db, social.id, social.creator_id, now);
    setSocialHost(deps.db, social.id, target.id);
    clearHostTransferRequests(deps.db, "social", social.id);
    recordEventLine(deps.db, {
      circleId: social.circle_id,
      kind: "social",
      refId: social.id,
      hostId: target.id,
      title: social.note.trim() || "Free now",
      actorId: target.id,
      text: `${target.name} is now the host`,
      now,
    });
  });
  await notifyUsers(deps.db, deps.push, now, [
    { userId: social.creator_id, title: "Host changed", body: `You handed host to ${target.name}`, kind: "host-transfer", refId: social.id, tag: `host-transfer:social:${social.id}:${target.id}` },
    { userId: target.id, title: "You're the host", body: `${user.name} made you host of ${social.note.trim() || "Free now"}`, kind: "host-transfer", refId: social.id, tag: `host-transfer:social:${social.id}:${target.id}` },
  ], getCircleById(deps.db, social.circle_id));
  return socialPayload(deps.db, getSocial(deps.db, social.id)!, user.id, now);
}

export async function transferPlanHost(deps: AppDeps, user: UserRow, rawId: string, rawTargetId: string, requested: string | null = null) {
  const plan = planForHostTransfer(deps, user, rawId, requested);
  assertCurrentHost(user, plan.creator_id);
  const targetId = parseId(rawTargetId);
  const target = targetId === plan.creator_id ? undefined : joiningPlanMember(deps, plan, targetId);
  if (!target) throw new HttpError(400, "Only people who are in can become host.");
  const now = deps.now();
  withTx(deps.db, () => {
    setPlanReply(deps.db, plan.id, plan.creator_id, now, "coming", null, 0);
    setPlanHost(deps.db, plan.id, target.id);
    clearHostTransferRequests(deps.db, "plan", plan.id);
    recordEventLine(deps.db, {
      circleId: plan.circle_id,
      kind: "plan",
      refId: plan.id,
      hostId: target.id,
      title: plan.note,
      actorId: target.id,
      text: `${target.name} is now the host`,
      now,
    });
  });
  await notifyUsers(deps.db, deps.push, now, [
    { userId: plan.creator_id, title: "Host changed", body: `You handed host to ${target.name}`, kind: "host-transfer", refId: plan.id, tag: `host-transfer:plan:${plan.id}:${target.id}` },
    { userId: target.id, title: "You're the host", body: `${user.name} made you host of ${plan.note}`, kind: "host-transfer", refId: plan.id, tag: `host-transfer:plan:${plan.id}:${target.id}` },
  ], getCircleById(deps.db, plan.circle_id));
  return planPayload(deps.db, getPlan(deps.db, plan.id)!, isoDate(now, deps.config.tz), user.id, now);
}

export async function requestSocialHost(deps: AppDeps, user: UserRow, rawId: string, requested: string | null = null) {
  const social = socialForHostTransfer(deps, user, rawId, requested);
  if (social.creator_id === user.id) throw new HttpError(400, "you are already the host");
  const join = listSocialJoins(deps.db, social.id).find((row) => row.id === user.id);
  if (!join || !isInReply(join.reply)) throw new HttpError(400, "Only people who are in can ask to host.");
  const now = deps.now();
  setHostTransferRequest(deps.db, "social", social.id, user.id, now);
  await notifyUsers(deps.db, deps.push, now, [{
    userId: social.creator_id,
    title: "Host request",
    body: `${user.name} asked to host ${social.note.trim() || "Free now"}`,
    kind: "host-request",
    refId: `${social.id}:${user.id}`,
    tag: `host-request:social:${social.id}:${user.id}`,
  }], getCircleById(deps.db, social.circle_id));
  return socialPayload(deps.db, social, user.id, now);
}

export async function requestPlanHost(deps: AppDeps, user: UserRow, rawId: string, requested: string | null = null) {
  const plan = planForHostTransfer(deps, user, rawId, requested);
  if (plan.creator_id === user.id) throw new HttpError(400, "you are already the host");
  const join = listPlanJoins(deps.db, plan.id).find((row) => row.id === user.id);
  if (!join || !isInReply(join.reply)) throw new HttpError(400, "Only people who are in can ask to host.");
  const now = deps.now();
  setHostTransferRequest(deps.db, "plan", plan.id, user.id, now);
  await notifyUsers(deps.db, deps.push, now, [{
    userId: plan.creator_id,
    title: "Host request",
    body: `${user.name} asked to host ${plan.note}`,
    kind: "host-request",
    refId: `${plan.id}:${user.id}`,
    tag: `host-request:plan:${plan.id}:${user.id}`,
  }], getCircleById(deps.db, plan.circle_id));
  return planPayload(deps.db, plan, isoDate(now, deps.config.tz), user.id, now);
}

export function cancelSocialHostRequest(deps: AppDeps, user: UserRow, rawId: string, requested: string | null = null) {
  const social = socialForHostTransfer(deps, user, rawId, requested);
  deleteHostTransferRequest(deps.db, "social", social.id, user.id);
  return socialPayload(deps.db, social, user.id, deps.now());
}

export function cancelPlanHostRequest(deps: AppDeps, user: UserRow, rawId: string, requested: string | null = null) {
  const plan = planForHostTransfer(deps, user, rawId, requested);
  deleteHostTransferRequest(deps.db, "plan", plan.id, user.id);
  return planPayload(deps.db, plan, isoDate(deps.now(), deps.config.tz), user.id, deps.now());
}

export async function acceptSocialHostRequest(deps: AppDeps, user: UserRow, rawId: string, rawRequesterId: string, requested: string | null = null) {
  const social = socialForHostTransfer(deps, user, rawId, requested);
  const requesterId = parseId(rawRequesterId);
  if (!getHostTransferRequest(deps.db, "social", social.id, requesterId)) throw new HttpError(404, "host request not found");
  return transferSocialHost(deps, user, rawId, requesterId, requested);
}

export async function acceptPlanHostRequest(deps: AppDeps, user: UserRow, rawId: string, rawRequesterId: string, requested: string | null = null) {
  const plan = planForHostTransfer(deps, user, rawId, requested);
  const requesterId = parseId(rawRequesterId);
  if (!getHostTransferRequest(deps.db, "plan", plan.id, requesterId)) throw new HttpError(404, "host request not found");
  return transferPlanHost(deps, user, rawId, requesterId, requested);
}

export async function declineSocialHostRequest(deps: AppDeps, user: UserRow, rawId: string, rawRequesterId: string, requested: string | null = null) {
  const social = socialForHostTransfer(deps, user, rawId, requested);
  assertCurrentHost(user, social.creator_id);
  const requesterId = parseId(rawRequesterId);
  if (!getHostTransferRequest(deps.db, "social", social.id, requesterId)) throw new HttpError(404, "host request not found");
  deleteHostTransferRequest(deps.db, "social", social.id, requesterId);
  const requester = listMembers(deps.db, social.circle_id).find((member) => member.id === requesterId);
  if (requester) await notifyUsers(deps.db, deps.push, deps.now(), [{
    userId: requesterId,
    title: "Host request declined",
    body: `${user.name} declined your host request for ${social.note.trim() || "Free now"}`,
    kind: "host-request",
    refId: social.id,
    tag: `host-request-declined:social:${social.id}:${requesterId}`,
  }], getCircleById(deps.db, social.circle_id));
  return socialPayload(deps.db, social, user.id, deps.now());
}

export async function declinePlanHostRequest(deps: AppDeps, user: UserRow, rawId: string, rawRequesterId: string, requested: string | null = null) {
  const plan = planForHostTransfer(deps, user, rawId, requested);
  assertCurrentHost(user, plan.creator_id);
  const requesterId = parseId(rawRequesterId);
  if (!getHostTransferRequest(deps.db, "plan", plan.id, requesterId)) throw new HttpError(404, "host request not found");
  deleteHostTransferRequest(deps.db, "plan", plan.id, requesterId);
  await notifyUsers(deps.db, deps.push, deps.now(), [{
    userId: requesterId,
    title: "Host request declined",
    body: `${user.name} declined your host request for ${plan.note}`,
    kind: "host-request",
    refId: plan.id,
    tag: `host-request-declined:plan:${plan.id}:${requesterId}`,
  }], getCircleById(deps.db, plan.circle_id));
  return planPayload(deps.db, plan, isoDate(deps.now(), deps.config.tz), user.id, deps.now());
}

export async function endSocial(deps: AppDeps, user: UserRow, rawId: string, requested: string | null = null): Promise<void> {
  const id = parseId(rawId);
  const circle = requireCircle(deps, user.id, requested);
  const social = getSocial(deps.db, id);
  if (!social || social.circle_id !== circle.id || !canSeeEvent(deps.db, "social", social, user.id)) throw new HttpError(404, "social not found");
  assertEventHost(deps, user, circle.id, social.creator_id);
  if (!finishSocial(deps.db, social.id, deps.now())) throw new HttpError(404, "social not found");
  const notices = [];
  if (social.creator_id !== user.id) {
    const label = social.note.trim() || "your free post";
    notices.push(endedNotice(social.creator_id, `${user.name} ended ${label}`, "social", social.id));
  }
  const label = social.note.trim() || "Free now";
  for (const id of comingIds(listSocialJoins(deps.db, social.id), [user.id, social.creator_id])) {
    notices.push(endedNotice(id, `${user.name} ended ${label}`, "social", social.id));
  }
  await notifyUsers(deps.db, deps.push, deps.now(), notices, circle);
}

function endedNotice(userId: string, body: string, kind: "social" | "plan", refId: string) {
  return { userId, title: "Ended", body, kind: "ended", refId, tag: `ended:${kind}:${refId}` };
}

/** People who said they're in, minus the given ids. Declined and silent people are left out. */
function comingIds(joins: Array<{ id: string; reply: string | null }>, skip: string[]): string[] {
  return joins.filter((join) => isInReply(join.reply) && !skip.includes(join.id)).map((join) => join.id);
}

export function isInReply(reply: string | null | undefined): boolean {
  return reply === "coming" || reply === "join" || reply === "in";
}

function changeBody(changes: Array<{ name: string; next: string }>): string {
  return changes
    .map((change) => (change.next ? `${change.name} is now ${change.next}.` : `The ${change.name.toLowerCase()} was cleared.`))
    .join(" ");
}

export type EditLineChange = { field: "moved" | "place" | "title" | "end"; value: string };

/** One grey chat line for an edit: "Alex moved it to Sat · 19:00 and changed the place to Lola's". Empty when nothing to say. */
export function editLineText(name: string, changes: EditLineChange[]): string {
  const parts = changes.map(({ field, value }) => {
    if (field === "moved") return `moved it to ${value}`;
    if (field === "title") return `renamed it to ${value}`;
    if (field === "end") return value ? `changed the end to ${value}` : "removed the end";
    return value ? `changed the place to ${value}` : "removed the place";
  });
  if (!parts.length) return "";
  const joined = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
  return `${name} ${joined}`;
}

async function pushEdit(
  deps: AppDeps,
  now: number,
  userIds: string[],
  title: string,
  body: string,
  refId: string,
  url: string,
  circle: CircleRow,
  joining?: boolean,
): Promise<void> {
  const ids = [...new Set(userIds)];
  if (!ids.length || !body) return;
  await notifyUsers(deps.db, deps.push, now, ids.map((userId) => ({
    userId,
    title,
    body,
    kind: "plan-change",
    refId,
    tag: `plan-change:${refId}`,
    url,
    joining,
  })), circle);
}

/**
 * The start, reminder, expiry and end for a social edit. An untouched start and end change nothing.
 * A new start moves the window; a saved end that the new start passes is refused. A cleared end restores the default window.
 */
function socialSchedule(deps: AppDeps, social: SocialRow, body: Record<string, unknown>) {
  const kept = { startsAt: social.starts_at, remindedAt: social.reminded_at, expiresAt: social.expires_at, endsAt: social.ends_at };
  const startGiven = has(body, "startsAt") || has(body, "time");
  const end = readEnd(body);
  const endsOn = readEndsOn(body);
  if (!startGiven && end === undefined && endsOn === undefined) return kept;
  const now = deps.now();
  let { startsAt, remindedAt } = kept;
  if (startGiven) {
    const start = readStart({ startsAt: has(body, "startsAt") ? body.startsAt : body.time }, now, deps.config.tz);
    startsAt = start === undefined ? social.starts_at : start;
    remindedAt = startsAt != null && startsAt > now ? null : now;
  }
  const anchor = startsAt != null && startsAt > now ? startsAt : now;
  let endsAt: number | null = social.ends_at;
  if (end === null) endsAt = null;
  else {
    const resolved = resolveSocialEnd(end, endsOn, anchor, now, deps.config.tz);
    if (resolved !== undefined) endsAt = resolved;
    else if (endsAt != null && endsAt <= anchor) throw new HttpError(400, "The end must be after the start.");
  }
  return { startsAt, remindedAt, expiresAt: endsAt ?? anchor + deps.config.socialTtlMs, endsAt };
}

export async function editSocial(deps: AppDeps, user: UserRow, rawId: string, body: Record<string, unknown>, requested: string | null = null) {
  const id = parseId(rawId);
  const circle = requireCircle(deps, user.id, requested);
  const social = getSocial(deps.db, id);
  if (!social || social.circle_id !== circle.id || !canSeeEvent(deps.db, "social", social, user.id)) throw new HttpError(404, "social not found");
  if (social.expires_at <= deps.now()) throw new HttpError(410, "That post has ended.");
  assertEventHost(deps, user, circle.id, social.creator_id);
  // Only plans can live in more than one circle. Say so instead of silently dropping it.
  if (body.circleIds !== undefined) throw new HttpError(400, "Only plans can be shared with other circles.");
  rejectSocialRecurrence(body.recurrence);
  const savePayment = readPaymentEdit(deps, user, "social", social, listSocialJoins(deps.db, social.id), body);
  const saveInvitees = readInviteeEdit(deps, user, "social", social, [social.circle_id], body);
  const note = Object.prototype.hasOwnProperty.call(body, "note") ? cleanNote(body.note, false) : social.note;
  const place = Object.prototype.hasOwnProperty.call(body, "place") ? cleanPlace(body.place) : (social.place ?? "");
  let lat = social.lat;
  let lng = social.lng;
  if (Object.prototype.hasOwnProperty.call(body, "lat") || Object.prototype.hasOwnProperty.call(body, "lng")) {
    const point = readPoint(body);
    lat = point?.lat ?? null;
    lng = point?.lng ?? null;
  }
  const { startsAt, remindedAt, expiresAt, endsAt } = socialSchedule(deps, social, body);
  const noteChanged = note !== social.note;
  const placeChanged = place !== (social.place ?? "") || lat !== social.lat || lng !== social.lng;
  const timeChanged = startsAt !== social.starts_at;
  patchSocialDetails(deps.db, social.id, note, place, lat, lng, startsAt, remindedAt, expiresAt, endsAt);
  savePayment?.();
  saveInvitees?.();
  const changes = [];
  if (noteChanged) changes.push({ name: "Note", next: note });
  if (timeChanged) changes.push({ name: "Time", next: startsAt == null ? "" : clockLabel(startsAt, deps.config.tz) });
  if (endsAt !== social.ends_at) changes.push({ name: "End", next: endsAt == null ? "" : clockLabel(endsAt, deps.config.tz) });
  if (placeChanged) changes.push({ name: "Place", next: place ? audiencePlace(place) : "" });
  if (changes.length) {
    const label = note.trim() || "Free now";
    const fields = { Note: "title", Time: "moved", End: "end", Place: "place" } as const;
    const text = editLineText(user.name, changes.filter((c) => c.name !== "Note" || c.next).map((c) => ({ field: fields[c.name as keyof typeof fields], value: c.next })).filter((c) => c.field !== "moved" || c.value));
    if (text) {
      recordEventLine(deps.db, { circleId: circle.id, kind: "social", refId: social.id, hostId: social.creator_id, title: label, actorId: user.id, text, now: deps.now() });
    }
    const coming = visibleMembers(deps.db, "social", social, listMembers(deps.db, circle.id)).filter((member) => member.id !== user.id && member.id !== social.creator_id);
    await pushEdit(
      deps,
      deps.now(),
      coming.map((join) => join.id),
      `Updated: ${label}`,
      changeBody(changes),
      social.id,
      `/?chat=social:${social.id}`,
      circle,
    );
    if (user.id !== social.creator_id) {
      await pushEdit(
        deps,
        deps.now(),
        [social.creator_id],
        `${user.name} edited your free post: ${label}`,
        changeBody(changes),
        social.id,
        `/?chat=social:${social.id}`,
        circle,
      );
    }
  }
  const fresh = getSocial(deps.db, social.id);
  if (!fresh) throw new HttpError(500, "social missing");
  return socialPayload(deps.db, fresh, user.id, deps.now());
}

export async function endPlan(deps: AppDeps, user: UserRow, rawId: string, requested: string | null = null): Promise<void> {
  const id = parseId(rawId);
  const circle = requireCircle(deps, user.id, requested);
  const plan = getPlan(deps.db, id);
  if (!plan || !planInCircle(deps.db, plan.id, circle.id) || !canSeeEvent(deps.db, "plan", plan, user.id)) throw new HttpError(404, "plan not found");
  assertEventHost(deps, user, plan.circle_id, plan.creator_id);
  if (!finishPlan(deps.db, plan.id, deps.now())) throw new HttpError(404, "plan not found");
  const notices = [];
  if (plan.creator_id !== user.id) notices.push(endedNotice(plan.creator_id, `${user.name} ended ${plan.note}`, "plan", plan.id));
  for (const id of comingIds(listPlanJoins(deps.db, plan.id), [user.id, plan.creator_id])) {
    notices.push(endedNotice(id, `${user.name} ended ${plan.note}`, "plan", plan.id));
  }
  await notifyUsers(deps.db, deps.push, deps.now(), notices, getCircleById(deps.db, plan.circle_id) ?? circle);
  // A repeating plan gets its next one now that this one is over. The hourly sweep is the backstop.
  await materializeRecurringPlans(deps, plan.id);
}

/**
 * The end a plan edit leaves behind. An end or end date in the body is checked against the new start.
 * Otherwise a saved end keeps its length when the day or time moves, and the edit is refused if it would lose its time.
 */
function planEnd(
  plan: PlanRow,
  body: Record<string, unknown>,
  next: { forDate: string; atTime: string | null },
  now: number,
  tz: string,
): PlanSpan {
  const end = readEnd(body);
  const endsOn = readEndsOn(body);
  if (end !== undefined || endsOn !== undefined) {
    return resolvePlanSpan(end ?? undefined, endsOn, next.forDate, next.atTime, now, tz);
  }
  const shift = daysBetween(plan.for_date, next.forDate);
  const keptOn = plan.ends_on ? addDays(plan.ends_on, shift) : null;
  if (plan.ends_at == null) {
    if (keptOn && next.atTime) throw new HttpError(400, "Add an end time to end on another day.");
    return { endsAt: null, endsOn: keptOn };
  }
  if (!plan.at_time) return { endsAt: null, endsOn: keptOn };
  if (next.forDate === plan.for_date && next.atTime === plan.at_time) return { endsAt: plan.ends_at, endsOn: plan.ends_on };
  const moved = shiftPlanEnd(plan.ends_at, { forDate: plan.for_date, atTime: plan.at_time }, next, tz);
  if (moved == null) throw new HttpError(400, "Clear the end first, or keep a start time.");
  return { endsAt: moved, endsOn: keptOn };
}

/** A sent category wins (null resets to auto). Otherwise an auto category follows the title and description. */
function applyCategoryEdit(db: AppDeps["db"], plan: PlanRow, pick: Category | null | undefined, note: string, description: string | null): void {
  if (pick !== undefined) return setPlanCategory(db, plan.id, pick, note, description);
  const textChanged = note !== plan.note || (description || null) !== (plan.description || null);
  if (plan.category_manual === 0 && (textChanged || plan.category == null)) setPlanCategory(db, plan.id, null, note, description);
}

export async function editPlan(deps: AppDeps, user: UserRow, rawId: string, body: Record<string, unknown>, requested: string | null = null) {
  const id = parseId(rawId);
  const circle = requireCircle(deps, user.id, requested);
  const plan = getPlan(deps.db, id);
  if (!plan || !planInCircle(deps.db, plan.id, circle.id) || !canSeeEvent(deps.db, "plan", plan, user.id)) throw new HttpError(404, "plan not found");
  assertEventHost(deps, user, plan.circle_id, plan.creator_id);
  const now = deps.now();
  const today = isoDate(now, deps.config.tz);
  if (!isOpenPlan(plan, today, now)) throw new HttpError(410, "That plan has ended.");
  const note = Object.prototype.hasOwnProperty.call(body, "note") ? cleanNote(body.note, true) : plan.note;
  const place = Object.prototype.hasOwnProperty.call(body, "place") ? cleanPlace(body.place) : (plan.place ?? "");
  let lat = plan.lat;
  let lng = plan.lng;
  if (Object.prototype.hasOwnProperty.call(body, "lat") || Object.prototype.hasOwnProperty.call(body, "lng")) {
    const point = readPoint(body);
    lat = point?.lat ?? null;
    lng = point?.lng ?? null;
  }
  let atTime = plan.at_time;
  if (Object.prototype.hasOwnProperty.call(body, "time")) atTime = readClock(body.time);
  const askedDate = body.date == null || body.date === plan.for_date ? plan.for_date : readPlanDate(body.date, today);
  const recurrence = readRecurrenceEdit(deps, user, plan, body, askedDate);
  const forDate = recurrence.forDate;
  const dateChanged = forDate !== plan.for_date;
  const timeChanged = atTime !== plan.at_time;
  if (dateChanged || timeChanged) assertPlanClock(forDate, atTime, now, deps.config.tz);
  const placeChanged = place !== (plan.place ?? "") || lat !== plan.lat || lng !== plan.lng;
  const description = Object.prototype.hasOwnProperty.call(body, "description")
    ? cleanDescription(body.description)
    : (plan.description ?? "");
  // Validated up front, so a bad link is a 400 before anything is saved.
  const link = Object.prototype.hasOwnProperty.call(body, "link") ? cleanEventLink(body.link) : "";
  const wantedCircles = body.circleIds === undefined ? null : readPlanCircles(deps, user, plan, body.circleIds);
  const pick = readCategory(body);
  const savePayment = withColorEdit(readPaymentEdit(deps, user, "plan", plan, listPlanJoins(deps.db, plan.id), body), deps, plan.id, body);
  const span = planEnd(plan, body, { forDate, atTime }, now, deps.config.tz);
  const saveInvitees = readInviteeEdit(deps, user, "plan", plan, wantedCircles ?? listPlanCircleIds(deps.db, plan.id), body);
  const contentChanged = dateChanged || timeChanged || span.endsAt !== plan.ends_at || span.endsOn !== plan.ends_on
    || note !== plan.note || place !== (plan.place ?? "")
    || (description || null) !== (plan.description || null);
  patchPlanDetails(deps.db, plan.id, note, place, lat, lng, atTime, forDate, description || null, contentChanged ? now : null, span.endsAt, span.endsOn);
  applyCategoryEdit(deps.db, plan, pick, note, description || null);
  if (Object.prototype.hasOwnProperty.call(body, "link")) setPlanLink(deps.db, plan.id, link || null);
  savePayment?.();
  saveInvitees?.();
  recurrence.save?.();
  // Unlinked circles go first, so a move in the same save does not ping them.
  const kept = wantedCircles ? unlinkDropped(deps, plan.id, wantedCircles) : [];
  const lineChanges: EditLineChange[] = [];
  if (note !== plan.note) lineChanges.push({ field: "title", value: note });
  if (dateChanged || timeChanged) lineChanges.push({ field: "moved", value: `${shortDate(forDate, today)}${atTime ? ` · ${atTime}` : ""}` });
  if (span.endsAt !== plan.ends_at && !dateChanged && !timeChanged) lineChanges.push({ field: "end", value: span.endsAt == null ? "" : clockLabel(span.endsAt, deps.config.tz) });
  if (placeChanged) lineChanges.push({ field: "place", value: place ? audiencePlace(place) : "" });
  const lineText = editLineText(user.name, lineChanges);
  if (lineText) {
    recordEventLine(deps.db, { circleId: plan.circle_id, kind: "plan", refId: plan.id, hostId: plan.creator_id, title: note, actorId: user.id, text: lineText, now });
  }
  // Only a move (day, time, or place) pings people. Note or description edits stay quiet.
  if (dateChanged || timeChanged || placeChanged) {
    const spot = place ? audiencePlace(place) : "";
    const moved = dateChanged || timeChanged;
    const when = `${shortDate(forDate, today)}${atTime ? ` · ${atTime}` : ""}`;
    const title = moved ? `${note} moved to ${when}` : spot ? `${note} moved to ${spot}` : `${note}: place removed`;
    // Moves help undecided people choose, so every eligible member is alerted except decliners.
    const others = visibleMembers(deps.db, "plan", plan, listPlanAudience(deps.db, plan.id)).filter((member) =>
      member.id !== user.id && getPlanReply(deps.db, plan.id, member.id)?.reply !== "declined");
    await pushEdit(
      deps,
      now,
      others.map((member) => member.id),
      title,
      moved && spot ? spot : "Tap to see the plan.",
      plan.id,
      `/?chat=plan:${plan.id}`,
      getCircleById(deps.db, plan.circle_id) ?? circle,
      true,
    );
  }
  const fresh = getPlan(deps.db, plan.id);
  if (!fresh) throw new HttpError(500, "plan missing");
  if (wantedCircles) await linkAdded(deps, user, fresh, kept, wantedCircles, now, today);
  return planPayload(deps.db, fresh, today, user.id, deps.now());
}

const has = (body: Record<string, unknown>, key: string) => Object.prototype.hasOwnProperty.call(body, key);

/**
 * Reads invitees from an edit body. Host only, never circle admins. Validates now and returns the write
 * to run later, so a 400 or 403 happens before any other change is saved.
 */
function readInviteeEdit(
  deps: AppDeps,
  user: UserRow,
  kind: EventKind,
  event: { id: string; creator_id: string },
  circleIds: string[],
  body: Record<string, unknown>,
): (() => void) | null {
  if (!has(body, "invitees")) return null;
  if (user.id !== event.creator_id) throw new HttpError(403, "Only the host can change who it is for.");
  const ids = readInvitees(deps.db, body.invitees, event.creator_id, circleIds) ?? [];
  return () => setInvitees(deps.db, kind, event.id, ids);
}

/**
 * Adds the cardColor write (0..13, or null to go back to the id hash) to the payment write. It is read now, so a 400
 * happens before any change is saved. The host rule is already checked. Never a move: no push, no SEQUENCE bump.
 */
function withColorEdit(payment: (() => void) | null, deps: AppDeps, planId: string, body: Record<string, unknown>): (() => void) | null {
  if (!has(body, "cardColor")) return payment;
  const color = readCardColor(body.cardColor);
  return () => {
    payment?.();
    setPlanCardColor(deps.db, planId, color);
  };
}

/**
 * Reads price and collectorId from an edit body. Organizer only, never circle admins.
 * Validates everything now and returns the write to run later, so a 400 or 403 happens before any other change is saved.
 */
function readPaymentEdit(
  deps: AppDeps,
  user: UserRow,
  kind: EventKind,
  event: PayEvent,
  joins: Array<{ id: string; name: string; reply: string | null }>,
  body: Record<string, unknown>,
): (() => void) | null {
  const hasPrice = has(body, "price");
  const hasCollector = has(body, "collectorId");
  if (!hasPrice && !hasCollector) return null;
  if (user.id !== event.creator_id) throw new HttpError(403, "Only the organizer can change the price.");
  const price = hasPrice ? readPriceCents(body.price) : event.price_cents;
  let collector = event.collector_id;
  if (hasCollector) {
    const raw = body.collectorId;
    if (raw === null || raw === "") collector = null;
    else if (typeof raw !== "string") throw new HttpError(400, "collectorId must be a person");
    else {
      if (price == null) throw new HttpError(400, "Set a price first.");
      const id = parseId(raw);
      const going = goingPeople(event, joins as Parameters<typeof goingPeople>[1]);
      const paid = new Set(listEventPaid(deps.db, kind, event.id).map((row) => row.user_id));
      if (!canBeCollector(id, event.creator_id, going, paid)) {
        throw new HttpError(400, "The collector must be you or someone who is going and has already paid.");
      }
      collector = id === event.creator_id ? null : id;
    }
  }
  return () => {
    if (hasPrice) setEventPrice(deps.db, kind, event.id, price);
    if (price != null && hasCollector) setEventCollector(deps.db, kind, event.id, collector);
  };
}

/** Tick or untick who has paid. The organizer, the collector, or the person themselves. Allowed after the event ended. */
export function markPaid(
  deps: AppDeps,
  user: UserRow,
  kind: EventKind,
  rawId: string,
  body: Record<string, unknown>,
  requested: string | null = null,
) {
  const id = parseId(rawId);
  const circle = requireCircle(deps, user.id, requested);
  const event = kind === "plan" ? getPlan(deps.db, id) : getSocial(deps.db, id);
  if (!event) throw new HttpError(404, `${kind} not found`);
  if (kind === "plan" ? !planInCircle(deps.db, event.id, circle.id) : (event as { circle_id: string }).circle_id !== circle.id) {
    throw new HttpError(404, `${kind} not found`);
  }
  if (!canSeeEvent(deps.db, kind, event, user.id)) throw new HttpError(404, `${kind} not found`);
  if (typeof body.paid !== "boolean") throw new HttpError(400, "paid must be true or false");
  const targetId = body.userId === undefined || body.userId === null ? user.id : parseId(String(body.userId));
  if (event.price_cents == null) throw new HttpError(400, "This has no price.");
  const joins = kind === "plan" ? listPlanJoins(deps.db, event.id) : listSocialJoins(deps.db, event.id);
  const going = goingPeople(event, joins);
  const collectorId = effectiveCollectorId(event, going);
  if (!canSetPaid(user.id, event.creator_id, collectorId, targetId)) {
    throw new HttpError(403, "Only the organizer, the collector or that person can do that.");
  }
  if (!going.some((person) => person.id === targetId)) throw new HttpError(400, "That person is not going.");
  if (targetId === collectorId) throw new HttpError(400, "The collector does not pay.");
  setEventPaid(deps.db, kind, event.id, targetId, body.paid, user.id, deps.now());
  const now = deps.now();
  if (kind === "plan") {
    const fresh = getPlan(deps.db, event.id);
    if (!fresh) throw new HttpError(500, "plan missing");
    return planPayload(deps.db, fresh, isoDate(now, deps.config.tz), user.id, now);
  }
  const fresh = getSocial(deps.db, event.id);
  if (!fresh) throw new HttpError(500, "social missing");
  return socialPayload(deps.db, fresh, user.id, now);
}

/** circleIds is the full set. Creator only, their own circles only. The home circle always stays. */
function readPlanCircles(deps: AppDeps, user: UserRow, plan: PlanRow, raw: unknown): string[] {
  if (plan.creator_id !== user.id) throw new HttpError(403, "Only the host can do that.");
  if (!Array.isArray(raw) || raw.length > 20 || raw.some((id) => typeof id !== "string")) {
    throw new HttpError(400, "circleIds must be a list of circles");
  }
  const mine = new Set(listCirclesForUser(deps.db, user.id).map((item) => item.id));
  const wanted = new Set<string>([plan.circle_id]);
  for (const id of raw as string[]) {
    if (id === plan.circle_id) continue;
    if (!mine.has(id)) throw new HttpError(400, "You can only share with your own circles.");
    wanted.add(id);
  }
  return [...wanted];
}

/** Drops links not in the wanted set. No push. Returns the links that stay. */
function unlinkDropped(deps: AppDeps, planId: string, wanted: string[]): string[] {
  const before = listPlanCircleIds(deps.db, planId);
  for (const id of before) if (!wanted.includes(id)) unlinkPlanCircle(deps.db, planId, id);
  return before.filter((id) => wanted.includes(id));
}

/** Links new circles and sends each one the new-plan push once. The circles it was already in hear nothing. */
async function linkAdded(deps: AppDeps, user: UserRow, plan: PlanRow, kept: string[], wanted: string[], now: number, today: string): Promise<void> {
  const added = wanted.filter((id) => !kept.includes(id));
  if (!added.length) return;
  // Anyone who could already see it is skipped, so no one hears about it twice.
  const told = new Set<string>([user.id]);
  for (const id of kept) for (const member of listMembers(deps.db, id)) told.add(member.id);
  for (const id of added) {
    linkPlanCircle(deps.db, plan.id, id, now);
    const target = getCircleById(deps.db, id);
    if (!target) continue;
    const fresh = visibleMembers(deps.db, "plan", plan, listMembers(deps.db, id)).filter((member) => !told.has(member.id));
    for (const member of fresh) told.add(member.id);
    await notifyUsers(deps.db, deps.push, now, fresh.map((member) => ({
      userId: member.id,
      ...newPlanNotice(plan, user.name, today),
    })), target);
  }
}
