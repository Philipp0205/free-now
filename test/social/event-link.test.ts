import assert from "node:assert/strict";
import test from "node:test";
import { loadConfig } from "../../src/config.js";
import { HttpError } from "../../src/lib/http.js";
import { cleanEventLink } from "../../src/lib/validate.js";
import { materializeRecurringPlans } from "../../src/social/recurring-plans.js";
import { api, testEmail, withApp } from "../http.js";

const FRIENDLY = "That link doesn't look right. Use a web address like https://example.com";

function rejected(value: unknown): void {
  assert.throws(
    () => cleanEventLink(value),
    (error) => error instanceof HttpError && error.status === 400 && error.message === FRIENDLY,
    String(value),
  );
}

test("cleanEventLink keeps no link for empty input and trims", () => {
  assert.equal(cleanEventLink(undefined), "");
  assert.equal(cleanEventLink(null), "");
  assert.equal(cleanEventLink(""), "");
  assert.equal(cleanEventLink("   "), "");
  assert.equal(cleanEventLink("  https://example.com/a  "), "https://example.com/a");
});

test("cleanEventLink adds https:// to a bare domain and normalizes", () => {
  assert.equal(cleanEventLink("example.com/tickets"), "https://example.com/tickets");
  assert.equal(cleanEventLink("www.Example.com"), "https://www.example.com/");
  assert.equal(cleanEventLink("example.com:8080/x"), "https://example.com:8080/x");
  assert.equal(cleanEventLink("example.com:8080/?x=1"), "https://example.com:8080/?x=1");
  assert.equal(cleanEventLink("example.com:8080?x=1"), "https://example.com:8080/?x=1");
  assert.equal(cleanEventLink("HTTP://example.com/Menu?x=1#top"), "http://example.com/Menu?x=1#top");
});

test("cleanEventLink refuses other schemes, also with odd case and control characters", () => {
  for (const bad of [
    "javascript:alert(1)",
    "JaVaScRiPt:alert(1)",
    "  javascript:alert(1)",
    "\u0001javascript:alert(1)",
    "java\tscript:alert(1)",
    "data:text/html,<b>x</b>",
    "vbscript:msgbox(1)",
    "ftp://example.com/file",
    "file:///etc/passwd",
    "mailto:a@example.com",
  ]) rejected(bad);
});

test("cleanEventLink refuses bad hosts, userinfo, non-strings and long links", () => {
  for (const bad of ["https://", "https://localhost", "https://-.-", "https://user:pw@example.com", "https://user@example.com", "not a url", 42, {}, ["https://example.com"]]) {
    rejected(bad);
  }
  assert.equal(cleanEventLink(`https://example.com/${"a".repeat(400)}`).length, 420);
  rejected(`https://example.com/${"a".repeat(500)}`);
});

async function circle(port: number) {
  const alex = await api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name: "Alex" }, status: 201 });
  const created = await api(port, "POST", "/api/circles", { token: alex.token, body: { name: "friends" }, status: 201 });
  const sam = await api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name: "Sam", code: created.circle.inviteCode }, status: 201 });
  return { alex, sam };
}

test("create stores the link, every viewer gets it, and a bad link is a 400", async () => {
  await withApp(async ({ port, db }) => {
    const { alex, sam } = await circle(port);
    const create = (body: Record<string, unknown>, status = 201) =>
      api(port, "POST", "/api/plans", { token: alex.token, body: { note: "Film", ...body }, status });
    assert.equal((await create({})).plan.link, "");
    const made = await create({ link: " example.com/tickets " });
    assert.equal(made.plan.link, "https://example.com/tickets");
    const stored = db.prepare("SELECT link FROM plans WHERE id = ?").get(made.plan.id) as { link: string | null };
    assert.equal(stored.link, "https://example.com/tickets");
    assert.equal((await create({ link: "javascript:alert(1)" }, 400)).error, FRIENDLY);

    const listed = await api(port, "GET", "/api/plans", { token: sam.token, status: 200 });
    assert.equal(listed.plans.find((plan: { id: string }) => plan.id === made.plan.id).link, "https://example.com/tickets");
  });
});

test("PATCH sets, keeps when absent, clears with an empty string, and refuses a bad link", async () => {
  await withApp(async ({ port, db }) => {
    const { alex } = await circle(port);
    const made = await api(port, "POST", "/api/plans", { token: alex.token, body: { note: "Film" }, status: 201 });
    const patch = (body: Record<string, unknown>, status = 200) =>
      api(port, "PATCH", `/api/plans/${made.plan.id}`, { token: alex.token, body, status });
    assert.equal((await patch({ link: "https://example.com/a" })).plan.link, "https://example.com/a");
    assert.equal((await patch({ note: "Film night" })).plan.link, "https://example.com/a", "no link key keeps it");
    assert.equal((await patch({ link: "ftp://example.com" }, 400)).error, FRIENDLY);
    assert.equal((await patch({ note: "Film night" })).plan.link, "https://example.com/a", "a refused link changes nothing");
    assert.equal((await patch({ link: "" })).plan.link, "");
    const stored = db.prepare("SELECT link FROM plans WHERE id = ?").get(made.plan.id) as { link: string | null };
    assert.equal(stored.link, null);
  });
});

test("a repeating plan keeps its link when it rolls to the next day", async () => {
  await withApp(async (ctx) => {
    const { alex } = await circle(ctx.port);
    const body = { note: "Supper", date: "2026-06-03", time: "18:00", durationMin: 120, recurrence: "weekly", link: "example.com/menu" };
    const made = (await api(ctx.port, "POST", "/api/plans", { token: alex.token, body, status: 201 })).plan;
    assert.equal(made.forDate, "2026-06-03");
    const config = loadConfig({ PORT: "3000", DB_PATH: ":memory:", APP_TZ: "Europe/Berlin" });
    const now = Date.parse("2026-06-03T19:00:00Z");
    ctx.at(now);
    await materializeRecurringPlans({ db: ctx.db, push: { async send() {} }, config, now: () => now });
    const moved = ctx.db.prepare("SELECT for_date, link FROM plans WHERE id = ?").get(made.id) as { for_date: string; link: string | null };
    assert.equal(moved.for_date, "2026-06-10");
    assert.equal(moved.link, "https://example.com/menu");
  }, { tz: "Europe/Berlin" });
});
