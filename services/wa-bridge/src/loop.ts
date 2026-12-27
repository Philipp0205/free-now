import type { AckBody, Group, Job } from "./api.ts";

export type LoopDeps = {
  claim: () => Promise<Job[]>;
  ack: (body: AckBody) => Promise<void>;
  send: (groupJid: string, text: string) => Promise<string>;
  log: (msg: string) => void;
};

export type GroupsDeps = {
  listGroups: () => Promise<Group[]>;
  syncGroups: (groups: Group[]) => Promise<void>;
};

/** Makes sure a stored group id is a WhatsApp group JID. */
export function groupJid(id: string): string {
  return id.endsWith("@g.us") ? id : `${id}@g.us`;
}

/** Claims queued jobs, sends each to its group and acks the result. One failing job does not stop the rest. */
export async function runOnce(deps: LoopDeps): Promise<number> {
  const jobs = await deps.claim();
  for (const job of jobs) {
    const result = await sendJob(deps, job);
    if (!result.ok) deps.log(`job ${job.id} failed: ${result.error}`);
    await deps.ack({ id: job.id, ...result }).catch((e) => deps.log(`ack for ${job.id} failed: ${errText(e)}`));
  }
  return jobs.length;
}

function errText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

async function sendJob(deps: LoopDeps, job: Job): Promise<{ ok: true; waMessageId: string } | { ok: false; error: string }> {
  try {
    return { ok: true, waMessageId: await deps.send(groupJid(job.waGroupId), job.text) };
  } catch (err) {
    return { ok: false, error: errText(err) };
  }
}

/** Posts the groups this number takes part in (id and subject) to the app. */
export async function syncGroupsOnce(deps: GroupsDeps): Promise<number> {
  const groups = await deps.listGroups();
  await deps.syncGroups(groups);
  return groups.length;
}
