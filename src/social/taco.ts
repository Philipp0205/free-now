export type Source = { kind: "plan" | "social"; table: string; joins: string; fk: string; happened: string; at: string };

/** The two kinds of events circle heat counts, with the SQL for when each happened. */
export const SOURCES: Source[] = [
  { kind: "plan", table: "plans", joins: "plan_joins", fk: "plan_id", happened: "(e.for_date <= ? OR e.ended_at IS NOT NULL)", at: "COALESCE(e.ended_at, unixepoch(e.for_date) * 1000)" },
  { kind: "social", table: "socials", joins: "social_joins", fk: "social_id", happened: "COALESCE(e.starts_at, e.created_at) <= ?", at: "COALESCE(e.starts_at, e.created_at)" },
];

/** SQL for when event `e` happened, never later than the ? it is given (now). */
export function eventTimeSql(source: Source): string {
  return `MIN(?, ${source.at})`;
}
