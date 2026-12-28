import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { createApi, type AckBody, type Job } from "../services/wa-bridge/src/api.ts";
import { closeInfo, closeLine, pairingHint } from "../services/wa-bridge/src/close.ts";
import { loadConfig } from "../services/wa-bridge/src/config.ts";
import { groupJid, runOnce, syncGroupsOnce } from "../services/wa-bridge/src/loop.ts";

const job = (id: string, waGroupId = "123-456@g.us"): Job => ({ id, linkId: "l1", messageId: `m-${id}`, waGroupId, text: `hello ${id}`, createdAt: 1 });

function harness(jobs: Job[], failFor: string[] = []) {
  const acks: AckBody[] = [];
  const sent: Array<[string, string]> = [];
  const logs: string[] = [];
  const deps = {
    claim: async () => jobs,
    ack: async (b: AckBody) => void acks.push(b),
    send: async (g: string, t: string) => {
      if (failFor.some((id) => t.endsWith(id))) throw new Error("boom");
      sent.push([g, t]);
      return `wa-${sent.length}`;
    },
    log: (m: string) => void logs.push(m),
  };
  return { deps, acks, sent, logs };
}

test("claimed jobs are sent and acked ok with the message id", async () => {
  const h = harness([job("a"), job("b")]);
  assert.equal(await runOnce(h.deps), 2);
  assert.deepEqual(h.sent, [["123-456@g.us", "hello a"], ["123-456@g.us", "hello b"]]);
  assert.deepEqual(h.acks, [{ id: "a", ok: true, waMessageId: "wa-1" }, { id: "b", ok: true, waMessageId: "wa-2" }]);
});

test("a send failure acks ok:false and the next job still goes out", async () => {
  const h = harness([job("a"), job("b")], ["a"]);
  await runOnce(h.deps);
  assert.deepEqual(h.acks, [{ id: "a", ok: false, error: "boom" }, { id: "b", ok: true, waMessageId: "wa-1" }]);
  assert.equal(h.sent.length, 1);
});

test("a failed ack does not trigger a second send or stop the batch", async () => {
  const h = harness([job("a"), job("b")]);
  let calls = 0;
  h.deps.ack = async (b: AckBody) => {
    if (calls++ === 0) throw new Error("net down");
    h.acks.push(b);
  };
  await runOnce(h.deps);
  assert.equal(h.sent.length, 2);
  assert.deepEqual(h.acks.map((a) => a.id), ["b"]);
});

test("group id gets @g.us when missing", async () => {
  assert.equal(groupJid("123-456"), "123-456@g.us");
  assert.equal(groupJid("123-456@g.us"), "123-456@g.us");
  const h = harness([job("a", "999")]);
  await runOnce(h.deps);
  assert.equal(h.sent[0][0], "999@g.us");
});

test("groups sync posts the listed groups", async () => {
  let posted: unknown;
  const n = await syncGroupsOnce({ listGroups: async () => [{ id: "1@g.us", name: "Crew" }], syncGroups: async (g) => void (posted = g) });
  assert.equal(n, 1);
  assert.deepEqual(posted, [{ id: "1@g.us", name: "Crew" }]);
});

test("api client sends the bearer header and parses claim", async () => {
  const seen: Array<{ url: string; init: RequestInit }> = [];
  const fakeFetch = (async (url: string, init: RequestInit) => {
    seen.push({ url, init });
    return new Response(JSON.stringify({ jobs: [job("a")] }), { status: 200 });
  }) as unknown as typeof fetch;
  const api = createApi("https://app.example", "t".repeat(32), fakeFetch);
  assert.deepEqual(await api.claim(5), [job("a")]);
  assert.equal(seen[0].url, "https://app.example/api/wa/bridge/claim");
  assert.equal((seen[0].init.headers as Record<string, string>).authorization, `Bearer ${"t".repeat(32)}`);
  assert.equal(seen[0].init.body, JSON.stringify({ limit: 5 }));
});

test("api client throws on non-2xx without leaking the token", async () => {
  const fakeFetch = (async () => new Response("{}", { status: 404 })) as unknown as typeof fetch;
  const token = "s".repeat(32);
  const api = createApi("https://app.example", token, fakeFetch);
  await assert.rejects(api.ack({ id: "a", ok: true }), (e: Error) => /404/.test(e.message) && !e.message.includes(token));
  await assert.rejects(api.syncGroups([]), /404/);
  await assert.rejects(api.claim(), /404/);
});

test("config validates url and token", () => {
  const ok = { SPONTACO_URL: "https://app.example/", WA_BRIDGE_TOKEN: "x".repeat(32) };
  const cfg = loadConfig(ok);
  assert.equal(cfg.url, "https://app.example");
  assert.equal(cfg.pollMs, 5000);
  assert.equal(cfg.groupsMs, 300000);
  assert.equal(cfg.authDir, "./auth");
  assert.equal(cfg.pairPhone, null);
  assert.equal(cfg.logLevel, "warn");
  assert.equal(cfg.qrFile, path.join("./auth", "..", "link-qr.png"));
  assert.equal(loadConfig({ ...ok, WA_AUTH_DIR: "/data/auth" }).qrFile, path.join("/data/auth", "..", "link-qr.png"));
  assert.equal(loadConfig({ ...ok, WA_QR_FILE: "/tmp/q.png" }).qrFile, "/tmp/q.png");
  assert.equal(loadConfig({ ...ok, WA_LOG_LEVEL: "debug" }).logLevel, "debug");
  assert.throws(() => loadConfig({ ...ok, WA_LOG_LEVEL: "loud" }), /WA_LOG_LEVEL must be one of/);
  assert.equal(loadConfig({ ...ok, WA_PAIR_PHONE: "+1 555 0100" }).pairPhone, "15550100");
  assert.equal(loadConfig({ ...ok, SPONTACO_URL: "http://localhost:3000" }).url, "http://localhost:3000");
  assert.throws(() => loadConfig({ ...ok, SPONTACO_URL: "http://app.example" }), /https/);
  assert.throws(() => loadConfig({ ...ok, WA_BRIDGE_TOKEN: "short" }), /32/);
  assert.throws(() => loadConfig({ WA_BRIDGE_TOKEN: ok.WA_BRIDGE_TOKEN }), /SPONTACO_URL/);
});

test("close log lines carry code, message and data", () => {
  const err = { output: { statusCode: 516 }, message: "Stream Errored", data: { tag: "stream:error" } };
  assert.equal(closeLine(closeInfo(err)), 'whatsapp closed (code 516, Stream Errored, {"tag":"stream:error"})');
  assert.equal(closeLine(closeInfo(undefined)), "whatsapp closed (code unknown)");
  assert.match(closeLine(closeInfo({ output: { statusCode: 515 } })), /asked for a restart \(code 515\), reconnecting/);
});

test("pairing hint only before the first connect, for 401 and 516", () => {
  assert.match(pairingHint(516, false) ?? "", /pairing rejected by WhatsApp \(code 516\).*#2935/);
  assert.match(pairingHint(401, false) ?? "", /code 401/);
  assert.equal(pairingHint(401, true), null);
  assert.equal(pairingHint(408, false), null);
});
