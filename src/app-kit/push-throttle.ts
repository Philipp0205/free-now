// Push anti-spam. In-memory, one server process, keyed by user id. node: only.

export type PushThrottleOptions = {
  /** Same user, same kind:refId inside this window: collapse. Default 2 minutes. */
  collapseMs?: number;
  /** Most non-critical pushes one user gets per rolling window. Default 10. */
  maxPerHour?: number;
  /** Length of the rolling window for the cap. Default one hour. */
  capWindowMs?: number;
  /** Kinds that are never throttled or counted. Default none. */
  criticalKinds?: Iterable<string>;
};

export type PushVerdict = "ok" | "collapse" | "cap";

export type PushThrottle = {
  /** `skipCollapse`: ignore the collapse window; the hourly cap still applies and the push is recorded. */
  check(userId: string, kind: string, refId: string | null, now: number, skipCollapse?: boolean): PushVerdict;
};

/** Allowed pushes are recorded; skipped ones are not. The clock is the `now` argument. */
export function createPushThrottle(options: PushThrottleOptions = {}): PushThrottle {
  const collapseMs = options.collapseMs ?? 120_000;
  const maxPerHour = options.maxPerHour ?? 10;
  const capWindowMs = options.capWindowMs ?? 3_600_000;
  const critical = new Set(options.criticalKinds ?? []);
  const sent = new Map<string, Array<{ at: number; key: string }>>();

  return {
    check(userId, kind, refId, now, skipCollapse = false) {
      if (critical.has(kind)) return "ok";
      const recent = (sent.get(userId) ?? []).filter((entry) => now - entry.at < capWindowMs);
      const key = `${kind}:${refId ?? ""}`;
      let verdict: PushVerdict = "ok";
      if (!skipCollapse && recent.some((entry) => entry.key === key && now - entry.at < collapseMs)) verdict = "collapse";
      else if (recent.length >= maxPerHour) verdict = "cap";
      else recent.push({ at: now, key });
      if (recent.length === 0) sent.delete(userId);
      else sent.set(userId, recent);
      // Drop users whose newest push is out of the window, so the map cannot grow without bound.
      for (const [id, entries] of sent) {
        if (entries.length === 0 || now - entries[entries.length - 1].at >= capWindowMs) sent.delete(id);
      }
      return verdict;
    },
  };
}
