import assert from "node:assert/strict";
import test from "node:test";
import { api, START, withApp, testEmail } from "../http.js";

type Person = { token: string; user: { id: string } };

function field(event: string[] | undefined, name: string): string | undefined {
  return event?.find((row) => row.startsWith(`${name}:`) || row.startsWith(`${name};`))?.replace(/^[^:]*:/, "");
}

/** The VEVENT blocks of a feed as unfolded lines, keyed by UID. */
function events(text: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  let current: string[] | null = null;
  for (const line of text.replace(/\r\n /g, "").split("\r\n")) {
    if (line === "BEGIN:VEVENT") current = [];
    else if (line === "END:VEVENT" && current) {
      out.set(current.find((row) => row.startsWith("UID:"))!.slice(4), current);
      current = null;
    } else current?.push(line);
  }
  return out;
}

test("moving a plan's day or time keeps the UID and raises SEQUENCE, LAST-MODIFIED and DTSTAMP on every fetch", async () => {
  await withApp(async ({ port, at }) => {
    const start = (name: string): Promise<Person> => api(port, "POST", "/api/auth/start", { body: { name, email: testEmail() }, status: 201 });
    const alex = await start("Alex");
    const circle = (await api(port, "POST", "/api/circles", { token: alex.token, body: { name: "Friends" }, status: 201 })).circle;
    const plan = (await api(port, "POST", `/api/plans?circle=${circle.id}`, {
      token: alex.token,
      body: { note: "Sushi night", place: "Sushi Bar", date: "2026-06-02", time: "19:00" },
      status: 201,
    })).plan as { id: string };
    const turnOn = await fetch(`http://127.0.0.1:${port}/api/me/calendar-feed`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${alex.token}` },
      body: "{}",
    });
    const feed = ((await turnOn.json()) as { url: string }).url;
    const read = async () => {
      const res = await fetch(`http://127.0.0.1:${port}${new URL(feed).pathname}`);
      return events(await res.text()).get(`${plan.id}@hangry`)!;
    };
    const edit = (body: Record<string, unknown>) =>
      api(port, "PATCH", `/api/plans/${plan.id}?circle=${circle.id}`, { token: alex.token, body, status: 200 });

    const seen = [await read()];
    // Day and time moves, one second or more apart.
    for (const [offset, body] of [[60_000, { date: "2026-06-03" }], [61_000, { time: "20:00" }], [62_000, { date: "2026-06-04" }], [90_000, { time: "21:00" }]] as const) {
      at(START + offset);
      await edit(body);
      seen.push(await read());
    }
    for (let i = 1; i < seen.length; i++) {
      assert.equal(field(seen[i], "UID"), field(seen[0], "UID"));
      assert.ok(Number(field(seen[i], "SEQUENCE")) > Number(field(seen[i - 1], "SEQUENCE")), `SEQUENCE rises on edit ${i}`);
      assert.ok(field(seen[i], "LAST-MODIFIED")! > field(seen[i - 1], "LAST-MODIFIED")!, `LAST-MODIFIED rises on edit ${i}`);
      assert.ok(field(seen[i], "DTSTAMP")! > field(seen[i - 1], "DTSTAMP")!, `DTSTAMP rises on edit ${i}`);
    }
  });
});
