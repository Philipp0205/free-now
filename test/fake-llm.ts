import http from "node:http";
import type { AddressInfo } from "node:net";

// A tiny OpenAI-compatible gateway on 127.0.0.1 for tests. No test ever calls a real model.

export type FakeReply = { status?: number; content?: string; delayMs?: number };
export type FakeLlmCall = { path: string; auth: string | undefined; body: any };
export type FakeLlm = { base: string; calls: FakeLlmCall[]; reply: FakeReply; close: () => Promise<void> };

/** The receipt a good reply carries: two dishes and a tip, 17.00 in all. */
export const GOOD_RECEIPT = {
  items: [
    { name: "Margherita", qty: 1, amountCents: 900 },
    { name: "Beer", qty: 2, amountCents: 600 },
  ],
  subtotalCents: 1500,
  tipCents: 200,
  totalCents: 1700,
  currency: "EUR",
};

export async function startFakeLlm(reply: FakeReply = { content: JSON.stringify(GOOD_RECEIPT) }): Promise<FakeLlm> {
  const calls: FakeLlmCall[] = [];
  const fake: FakeLlm = { base: "", calls, reply, close: async () => undefined };
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      let body: unknown = null;
      try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { /* keep null */ }
      calls.push({ path: req.url ?? "", auth: req.headers.authorization, body });
      const answer = fake.reply;
      setTimeout(() => {
        res.writeHead(answer.status ?? 200, { "content-type": "application/json" });
        res.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: answer.content ?? "" } }] }));
      }, answer.delayMs ?? 0);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  fake.base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  fake.close = async () => {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  };
  return fake;
}
