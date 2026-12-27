export type Job = { id: string; linkId: string; messageId: string; waGroupId: string; text: string; createdAt: number };
export type Group = { id: string; name: string };
export type AckBody = { id: string; ok: boolean; waMessageId?: string; error?: string };

export type Api = {
  claim(limit?: number): Promise<Job[]>;
  ack(body: AckBody): Promise<void>;
  syncGroups(groups: Group[]): Promise<void>;
};

/** A small client for the app's bridge endpoints. Any non-2xx response throws. */
export function createApi(baseUrl: string, token: string, fetchFn: typeof fetch = fetch): Api {
  async function post<T>(path: string, body: unknown): Promise<T> {
    const res = await fetchFn(`${baseUrl}/api/wa/bridge/${path}`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`bridge ${path} failed with HTTP ${res.status}`);
    return (await res.json()) as T;
  }
  return {
    claim: async (limit) => (await post<{ jobs: Job[] }>("claim", limit ? { limit } : {})).jobs,
    ack: async (body) => void (await post("ack", body)),
    syncGroups: async (groups) => void (await post("groups", { groups })),
  };
}
