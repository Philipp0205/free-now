import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import http from "node:http";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import test from "node:test";
import type { Event } from "@sentry/node";

const FIXTURE = "test/sentry-fixture.ts";

type Fixture = { child: ChildProcess; port: number };

async function startFixture(env: NodeJS.ProcessEnv): Promise<Fixture> {
  const child = spawn(process.execPath, ["--import", "tsx", FIXTURE], {
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  const ready = new Promise<number>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`fixture did not start: ${output}`)), 10_000);
    child.stdout?.on("data", (chunk: Buffer) => {
      output += chunk.toString();
      const match = output.match(/PORT=(\d+)/);
      if (match) {
        clearTimeout(timer);
        resolve(Number(match[1]));
      }
    });
    child.once("error", reject);
    child.once("exit", (code) => reject(new Error(`fixture exited (${code}): ${output}`)));
  });
  return { child, port: await ready };
}

async function stopFixture(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null) return;
  child.kill("SIGTERM");
  await once(child, "exit");
}

async function sendRequest(port: number, options: http.RequestOptions, body?: string): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const request = http.request({ host: "127.0.0.1", port, ...options }, (response) => {
      response.resume();
      response.once("end", resolve);
    });
    request.once("error", reject);
    request.end(body);
  });
}

test("Sentry stays disabled without a DSN and the server still starts", async () => {
  const env = { ...process.env, SENTRY_DSN: "" };
  const fixture = await startFixture(env);
  try {
    const response = await fetch(`http://127.0.0.1:${fixture.port}/api/health`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true });
  } finally {
    await stopFixture(fixture.child);
  }
});

test("beforeSend removes private request and event data", async () => {
  const previousDsn = process.env.SENTRY_DSN;
  delete process.env.SENTRY_DSN;
  try {
    const { scrubSentryEvent } = await import("../src/sentry.js");
    const event: Event = {
      request: {
        method: "POST",
        url: "https://example.test/api?private-query",
        query_string: "private-query",
        data: "private-body",
        cookies: { session: "private-cookie" },
        headers: { authorization: "Bearer private-token", cookie: "private-cookie" },
      },
      user: { id: "fake-user", email: "private-email" },
      message: "private chat text",
      extra: { calendar: "private-calendar" },
      exception: { values: [{ type: "Error", value: "private exception data" }] },
    };
    const scrubbed = scrubSentryEvent(event);
    assert.deepEqual(scrubbed.request, { method: "POST" });
    assert.deepEqual(scrubbed.user, { id: "fake-user" });
    assert.equal(scrubbed.message, undefined);
    assert.equal(scrubbed.extra, undefined);
    assert.equal(scrubbed.exception?.values?.[0]?.value, undefined);
    assert.doesNotMatch(JSON.stringify(scrubbed), /private-(query|body|cookie|token|email|chat|calendar|exception)/);
  } finally {
    if (previousDsn === undefined) delete process.env.SENTRY_DSN;
    else process.env.SENTRY_DSN = previousDsn;
  }
});

test("route errors reach the configured local Sentry endpoint without request secrets", async () => {
  const envelopes: string[] = [];
  const endpoint = http.createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      envelopes.push(Buffer.concat(chunks).toString());
      response.writeHead(200).end();
    });
  });
  endpoint.listen(0, "127.0.0.1");
  await once(endpoint, "listening");
  const address = endpoint.address();
  assert.ok(address && typeof address !== "string");

  const fixture = await startFixture({
    ...process.env,
    SENTRY_DSN: `http://public@127.0.0.1:${address.port}/1`,
    SENTRY_TRACES_SAMPLE_RATE: "0",
  });
  try {
    await sendRequest(
      fixture.port,
      {
        method: "GET",
        path: "/p/fixture?query-secret=private-query",
        headers: {
          "content-type": "application/json",
          cookie: "session=private-cookie",
          authorization: "Bearer private-token",
        },
      },
      '{"email":"private-body"}',
    );
    const until = Date.now() + 5_000;
    while (envelopes.length === 0 && Date.now() < until) await delay(25);
    assert.equal(envelopes.length, 1, "an error envelope should arrive");
    assert.match(envelopes[0], /sentry fixture route failure|SyntaxError/);
    assert.doesNotMatch(envelopes[0], /private-(query|body|cookie|token)/);
  } finally {
    await stopFixture(fixture.child);
    await new Promise<void>((resolve) => endpoint.close(() => resolve()));
  }
});
