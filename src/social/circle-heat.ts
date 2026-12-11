import type { DatabaseSync } from "node:sqlite";
import {
  HEAT_DECAY,
  HEAT_LEVELS,
  HEAT_MEETUP_MIN_PEOPLE,
  HEAT_POINTS,
  HEAT_PRAISE_MIN_PEOPLE,
  HEAT_WINDOW_DAYS,
} from "./taco-rules.js";
import { SOURCES, eventTimeSql, type Source } from "./taco.js";

const DAY = 24 * 60 * 60 * 1000;
const YES = "('coming', 'join', 'in')";
const CHAT_KINDS = "('text', 'gif', 'photo')";

export type CircleHeat = {
  score: number;
  level: number;
  name: string;
  next: { name: string; at: number } | null;
  toNext: number;
  meetupsThisWeek: number;
  plansThisWeek: number;
  pollsThisWeek: number;
  /** 0..100 fullness from the last 3 days only. */
  tummy: number;
  lastMeetupAt: number | null;
  praise: { name: string; at: number } | null;
  rules: {
    windowDays: number;
    levels: Array<{ level: number; name: string; at: number }>;
    points: { meetup: number; arrived: number; plan: number; poll: number; chat: number; chatCap: number };
  };
};

type Meetup = { at: number; people: number; arrived: boolean; host: string | null };

/** How much an item of this age still counts: 1 now, 0.5 at the window edge, 0 after it. */
export function heatWeight(at: number, now: number): number {
  const age = Math.max(0, now - at) / DAY;
  return age > HEAT_WINDOW_DAYS ? 0 : 1 - (HEAT_DECAY * age) / HEAT_WINDOW_DAYS;
}

/** Heat level, name and the step to the next one for a score. */
export function heatStatus(score: number): Pick<CircleHeat, "score" | "level" | "name" | "next" | "toNext"> {
  const total = Math.max(0, Math.round(score));
  let level = 0;
  while (level + 1 < HEAT_LEVELS.length && total >= HEAT_LEVELS[level + 1].at) level += 1;
  const next = HEAT_LEVELS[level + 1] ?? null;
  return {
    score: total,
    level,
    name: HEAT_LEVELS[level].name,
    next: next ? { name: next.name, at: next.at } : null,
    toNext: next ? next.at - total : 0,
  };
}

/** The ways an event shows up in a circle: made there, or (plans) shared into it. */
function scopeSql(source: Source): string {
  if (source.kind === "social") return "e.circle_id = ?";
  return "(e.circle_id = ? OR e.id IN (SELECT plan_id FROM plan_circles WHERE circle_id = ?))";
}

function scopeArgs(source: Source, circleId: string): string[] {
  return source.kind === "social" ? [circleId] : [circleId, circleId];
}

/** Happened events of the circle with how many people were in, whether anyone arrived live, and the host. */
function meetupsFor(db: DatabaseSync, circleId: string, now: number, today: string, from: number): Meetup[] {
  const found: Meetup[] = [];
  for (const source of SOURCES) {
    const guests = `(SELECT COUNT(*) FROM ${source.joins} g WHERE g.${source.fk} = e.id AND g.reply IN ${YES} AND g.blocked = 0 AND g.user_id <> e.creator_id)`;
    const arrived = `EXISTS (SELECT 1 FROM event_live l WHERE l.kind = '${source.kind}' AND l.event_id = e.id AND l.arrived_at IS NOT NULL)`;
    const host = "(SELECT u.name FROM users u JOIN memberships m ON m.user_id = u.id AND m.circle_id = ? WHERE u.id = e.creator_id)";
    const rows = db
      .prepare(
        `SELECT ${eventTimeSql(source)} AS at, 1 + ${guests} AS people, ${arrived} AS arrived, ${host} AS host
         FROM ${source.table} e WHERE ${source.happened} AND ${scopeSql(source)}`,
      )
      .all(now, circleId, source.kind === "plan" ? today : now, ...scopeArgs(source, circleId)) as Array<{ at: number; people: number; arrived: number; host: string | null }>;
    for (const row of rows) if (row.at >= from) found.push({ at: row.at, people: row.people, arrived: Boolean(row.arrived), host: row.host });
  }
  return found;
}

/** When each plan or social of the circle was made, inside the window. */
function madeAt(db: DatabaseSync, circleId: string, from: number): number[] {
  const times: number[] = [];
  for (const source of SOURCES) {
    const rows = db.prepare(`SELECT e.created_at AS at FROM ${source.table} e WHERE ${scopeSql(source)} AND e.created_at >= ?`).all(...scopeArgs(source, circleId), from) as Array<{ at: number }>;
    times.push(...rows.map((row) => row.at));
  }
  return times;
}

/** When each poll answer in the circle was given, inside the window. Counts only, never who. */
function pollAnswersAt(db: DatabaseSync, circleId: string, from: number): number[] {
  const rows = db
    .prepare(
      `SELECT v.created_at AS at FROM availability_poll_votes v
         JOIN availability_poll_options o ON o.id = v.option_id JOIN availability_polls p ON p.id = o.poll_id
         WHERE p.circle_id = ? AND v.created_at >= ?
       UNION ALL
       SELECT v.created_at AS at FROM poll_votes v
         JOIN messages m ON m.id = v.message_id JOIN chats c ON c.id = m.chat_id
         WHERE c.circle_id = ? AND c.kind <> 'dm' AND v.created_at >= ?`,
    )
    .all(circleId, from, circleId, from) as Array<{ at: number }>;
  return rows.map((row) => row.at);
}

/** When each normal chat message in the circle's chats was sent, inside the window. */
function chatAt(db: DatabaseSync, circleId: string, from: number): number[] {
  const rows = db
    .prepare(
      `SELECT m.created_at AS at FROM messages m JOIN chats c ON c.id = m.chat_id
       WHERE c.circle_id = ? AND c.kind <> 'dm' AND m.deleted_at IS NULL AND m.kind IN ${CHAT_KINDS} AND m.created_at >= ?`,
    )
    .all(circleId, from) as Array<{ at: number }>;
  return rows.map((row) => row.at);
}

const weighed = (times: number[], each: number, now: number) => times.reduce((sum, at) => sum + each * heatWeight(at, now), 0);

/** The decayed heat sum of a circle's items. Meetups here already have enough people. */
function heatSum(meetups: Meetup[], made: number[], answers: number[], chats: number[], now: number): number {
  const meetup = weighed(meetups.map((m) => m.at), HEAT_POINTS.meetup, now);
  const arrived = weighed(meetups.filter((m) => m.arrived).map((m) => m.at), HEAT_POINTS.arrived, now);
  const chat = Math.min(HEAT_POINTS.chatCap, weighed(chats, HEAT_POINTS.chat, now));
  return meetup + arrived + weighed(made, HEAT_POINTS.plan, now) + weighed(answers, HEAT_POINTS.poll, now) + chat;
}

const TUMMY_DAYS = 3;
const TUMMY_FOOD = { meetup: 40, plan: 15, poll: 5, chat: 1, chatCap: 10 } as const;

/** How full the circle taco is, 0..100: the same decay idea as heat, over the last 3 days of food only. */
function tummyFor(meetups: Meetup[], made: number[], answers: number[], chats: number[], now: number): number {
  const weight = (at: number) => {
    const age = Math.max(0, now - at);
    return age > TUMMY_DAYS * DAY ? 0 : 1 - (HEAT_DECAY * age) / (TUMMY_DAYS * DAY);
  };
  const sum = (times: number[], each: number) => times.reduce((total, at) => total + each * weight(at), 0);
  const food = sum(meetups.map((m) => m.at), TUMMY_FOOD.meetup) + sum(made, TUMMY_FOOD.plan) + sum(answers, TUMMY_FOOD.poll);
  return Math.min(100, Math.round(food + Math.min(TUMMY_FOOD.chatCap, sum(chats, TUMMY_FOOD.chat))));
}

/** The host's first name for the latest meetup with a good crowd, or null. */
function praiseFor(meetups: Meetup[]): CircleHeat["praise"] {
  const crowd = meetups.filter((m) => m.people >= HEAT_PRAISE_MIN_PEOPLE && m.host).sort((a, b) => b.at - a.at)[0];
  const name = crowd?.host?.trim().split(/\s+/)[0];
  return crowd && name ? { name, at: crowd.at } : null;
}

function heatRules(): CircleHeat["rules"] {
  return {
    windowDays: HEAT_WINDOW_DAYS,
    levels: HEAT_LEVELS.map((level, i) => ({ level: i, name: level.name, at: level.at })),
    points: { ...HEAT_POINTS },
  };
}

/**
 * How lively a circle was in the last HEAT_WINDOW_DAYS days, with a gentle decay. Meetups count most, then new plans,
 * poll answers and a little chat. Everyone counts the same, so the result holds no per-person numbers.
 */
export function circleHeat(db: DatabaseSync, circleId: string, now: number, today: string): CircleHeat {
  const from = now - HEAT_WINDOW_DAYS * DAY;
  const week = now - 7 * DAY;
  const meetups = meetupsFor(db, circleId, now, today, from).filter((m) => m.people >= HEAT_MEETUP_MIN_PEOPLE);
  const made = madeAt(db, circleId, from);
  const answers = pollAnswersAt(db, circleId, from);
  const chats = chatAt(db, circleId, from);
  return {
    ...heatStatus(heatSum(meetups, made, answers, chats, now)),
    meetupsThisWeek: meetups.filter((m) => m.at > week).length,
    plansThisWeek: made.filter((at) => at > week).length,
    pollsThisWeek: answers.filter((at) => at > week).length,
    tummy: tummyFor(meetups, made, answers, chats, now),
    lastMeetupAt: meetups.length ? Math.max(...meetups.map((m) => m.at)) : null,
    praise: praiseFor(meetups),
    rules: heatRules(),
  };
}
