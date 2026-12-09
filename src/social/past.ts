import type { AppDeps } from "../app.js";
import { colorHex } from "../chat/chat-color.js";
import { getPlanReply, getSocialReply, listPastPlans, listPastSocials, listPlanJoins, listSocialJoins } from "../db.js";
import { visiblePaymentUrls, visibleWeroEmails } from "../lib/payment-url.js";
import { addDays, clockLabel, isoDate } from "../lib/time.js";
import { isInReply } from "./events.js";
import { momentField } from "./moment.js";
import { isPlanCancelled, isSocialCancelled } from "./over.js";
import { planPayload, socialPayload } from "./payload.js";
import { planEndTime } from "./recent.js";
import { type PersonStatus, visibleStatuses } from "./status.js";
import { visibleEvents } from "./visibility.js";

type PastEvent = {
  kind: "social" | "plan";
  id: string;
  note: string;
  day: string;
  at: number;
  time: string;
  place: string;
  host: { id: string; name: string; color: string; avatarRev: number | null; status: PersonStatus | null; paymentUrl: string | null; weroEmail: string | null };
  people: Array<{ id: string; name: string; color: string; avatarRev: number | null; status: PersonStatus | null; paymentUrl: string | null; weroEmail: string | null; arriveAt: number | null }>;
  moment?: ReturnType<typeof momentField>["moment"];
  /** The full card payload, the same shape home gets for an ended event, so the Past chip can draw real cards. */
  item: object;
};

export function pastDays(deps: AppDeps, circleId: string, viewerId: string) {
  const now = deps.now();
  const today = isoDate(now, deps.config.tz);
  const statuses = visibleStatuses(deps.db, viewerId, now);
  const payments = visiblePaymentUrls(deps.db, viewerId);
  const weroEmails = visibleWeroEmails(deps.db, viewerId);
  const events: PastEvent[] = [];
  for (const social of visibleEvents(deps.db, "social", listPastSocials(deps.db, circleId, now), viewerId)) {
    if (getSocialReply(deps.db, social.id, viewerId)?.blocked || isSocialCancelled(social, now)) continue;
    const at = social.starts_at ?? social.created_at;
    events.push({
      kind: "social",
      id: social.id,
      note: social.note,
      day: isoDate(at, deps.config.tz),
      at,
      time: clockLabel(at, deps.config.tz),
      place: social.place ?? "",
      host: { id: social.creator_id, name: social.creator_name, color: colorHex(social.creator_id, social.creator_color), avatarRev: social.creator_avatar_rev || null, status: statuses.get(social.creator_id) ?? null, paymentUrl: payments.get(social.creator_id) ?? null, weroEmail: weroEmails.get(social.creator_id) ?? null },
      people: listSocialJoins(deps.db, social.id)
        .filter((join) => isInReply(join.reply))
        .map((join) => ({ id: join.id, name: join.name, color: colorHex(join.id, join.color), avatarRev: join.avatar_rev || null, status: statuses.get(join.id) ?? null, paymentUrl: payments.get(join.id) ?? null, weroEmail: weroEmails.get(join.id) ?? null, arriveAt: join.arrive_at })),
      item: { ...socialPayload(deps.db, social, viewerId, now), endTime: social.expires_at },
    });
  }
  for (const plan of visibleEvents(deps.db, "plan", listPastPlans(deps.db, circleId, today, now), viewerId)) {
    if (getPlanReply(deps.db, plan.id, viewerId)?.blocked || isPlanCancelled(plan, deps.config.tz)) continue;
    const at = plan.ended_at ?? plan.created_at;
    // A plan that ran past its end time (no manual end) belongs on its own day.
    const day = plan.for_date < today || plan.ended_at == null ? plan.for_date : isoDate(at, deps.config.tz);
    events.push({
      kind: "plan",
      id: plan.id,
      note: plan.note,
      day,
      at,
      time: plan.at_time ?? "",
      place: plan.place ?? "",
      host: { id: plan.creator_id, name: plan.creator_name, color: colorHex(plan.creator_id, plan.creator_color), avatarRev: plan.creator_avatar_rev || null, status: statuses.get(plan.creator_id) ?? null, paymentUrl: payments.get(plan.creator_id) ?? null, weroEmail: weroEmails.get(plan.creator_id) ?? null },
      people: listPlanJoins(deps.db, plan.id)
        .filter((join) => isInReply(join.reply))
        .map((join) => ({ id: join.id, name: join.name, color: colorHex(join.id, join.color), avatarRev: join.avatar_rev || null, status: statuses.get(join.id) ?? null, paymentUrl: payments.get(join.id) ?? null, weroEmail: weroEmails.get(join.id) ?? null, arriveAt: join.arrive_at })),
      ...momentField(deps.db, plan, viewerId, today, now),
      item: { ...planPayload(deps.db, plan, today, viewerId, now), endTime: planEndTime(plan, deps.config.tz) },
    });
  }
  events.sort((a, b) => b.day.localeCompare(a.day) || b.at - a.at || b.id.localeCompare(a.id));
  const days: Array<{ day: string; label: string; events: PastEvent[] }> = [];
  for (const event of events) {
    const last = days.at(-1);
    if (!last || last.day !== event.day) {
      days.push({ day: event.day, label: pastDayLabel(event.day, today), events: [event] });
    } else last.events.push(event);
  }
  return days;
}

function pastDayLabel(day: string, today: string): string {
  if (day === today) return "Today";
  if (day === addDays(today, -1)) return "Yesterday";
  const month = Number(day.slice(5, 7));
  const date = Number(day.slice(8, 10));
  const names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${date} ${names[month - 1] ?? ""}`.trim();
}
