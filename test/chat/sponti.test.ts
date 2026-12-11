import assert from "node:assert/strict";
import test from "node:test";
import { flushChatNotices } from "../../src/chat/chat.js";
import { SPONTI_LINES, SPONTI_COLOR, LINES_PER_CIRCLE, LINES_PER_DAY, spontiLine } from "../../src/chat/sponti.js";
import { contrast, hex } from "../contrast.js";
import { api, withApp, type AppCtx, type SentPush, testEmail } from "../http.js";

// Fake people only. Sponti's replies are random, so these tests check a reply against its list.

function withChat(fn: (ctx: AppCtx<SentPush>) => Promise<void>) {
  return withApp(async (ctx) => {
    try {
      await fn(ctx);
    } finally {
      await flushChatNotices(true);
    }
  }, { sent: "envelope" });
}

type Person = { token: string; user: { id: string; name: string } };
type Message = { id: string; name: string; text: string; sponti: boolean; goblin: boolean; mine: boolean; color: string | null; canDelete: boolean; canEdit: boolean };
type TaughtLine = { id: string; text: string; author: string; mine: boolean };

async function circleOf(port: number, names: string[], circleName = "friends") {
  const [first, ...rest] = names;
  const host: Person = await api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name: first }, status: 201 });
  const created = await api(port, "POST", "/api/circles", { token: host.token, body: { name: circleName }, status: 201 });
  const people: Person[] = [host];
  for (const name of rest) {
    people.push(await api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name, code: created.circle.inviteCode }, status: 201 }));
  }
  return { people, circleId: created.circle.id as string };
}

const say = (port: number, person: Person, text: string, path = "/api/circles/chat") =>
  api(port, "POST", path, { token: person.token, body: { text }, status: 201 });
const lastReply = (posted: { chat: { messages: Message[] } }) => posted.chat.messages.at(-1)!;
const linesOf = async (port: number, person: Person, circleId?: string) =>
  (await api(port, "GET", `/api/me${circleId ? `?circle=${circleId}` : ""}`, { token: person.token, status: 200 })).spontiLines as TaughtLine[];
const oneOf = (kind: keyof typeof SPONTI_LINES, text: string) => (SPONTI_LINES[kind] as readonly string[]).includes(text);

test("@Sponti saves the trimmed line for the circle and answers in the thread with kind sponti", async () => {
  await withChat(async ({ port }) => {
    const { people: [alex] } = await circleOf(port, ["Alex Rivera"]);
    const posted = await say(port, alex, "@sponti   tacos are just edible hugs  ");
    const reply = lastReply(posted);
    assert.equal(reply.sponti, true);
    assert.equal(reply.goblin, false);
    assert.equal(reply.name, "Sponti");
    assert.equal(reply.color, SPONTI_COLOR);
    assert.equal(reply.mine, false);
    assert.equal(reply.canDelete, false);
    assert.equal(reply.canEdit, false);
    assert.ok(oneOf("learned", reply.text), reply.text);
    const lines = await linesOf(port, alex);
    assert.deepEqual(lines.map(({ text, author, mine }) => ({ text, author, mine })), [{ text: "tacos are just edible hugs", author: "Alex", mine: true }]);
  });
});

test("@Sponti with no text gets a hint, a bad length gets the size reply, and nothing is saved", async () => {
  await withChat(async ({ port }) => {
    const { people: [alex] } = await circleOf(port, ["Alex"]);
    for (const text of ["@Sponti", "  @sponti  "]) assert.ok(oneOf("hint", lastReply(await say(port, alex, text)).text), text);
    const bad = ["@Sponti hi", `@Sponti ${"x".repeat(81)}`, "@Sponti see https://example.com now", "@Sponti www.example.com is fun"];
    for (const text of bad) assert.ok(oneOf("size", lastReply(await say(port, alex, text)).text), text);
    assert.ok(oneOf("learned", lastReply(await say(port, alex, `@Sponti ${"y".repeat(80)}`)).text));
    assert.equal((await linesOf(port, alex)).length, 1);
  });
});

test("a person gets 10 lines a day, then Sponti is full", async () => {
  await withChat(async ({ port }) => {
    const { people: [alex, bo] } = await circleOf(port, ["Alex", "Bo"]);
    for (let i = 0; i < LINES_PER_DAY; i += 1) assert.ok(oneOf("learned", lastReply(await say(port, alex, `@Sponti line number ${i}`)).text));
    assert.ok(oneOf("full", lastReply(await say(port, alex, "@Sponti one more line")).text));
    assert.equal((await linesOf(port, alex)).length, LINES_PER_DAY);
    assert.ok(oneOf("learned", lastReply(await say(port, bo, "@Sponti bo can still teach")).text));
  });
});

test("a circle keeps its newest 50 lines and the oldest drops", async () => {
  await withChat(async ({ port }) => {
    const { people } = await circleOf(port, ["Ann", "Bob", "Cy", "Di", "Ed", "Flo"]);
    for (let i = 0; i < LINES_PER_CIRCLE + 2; i += 1) await say(port, people[i % people.length], `@Sponti line ${i}`);
    const lines = await linesOf(port, people[0]);
    assert.equal(lines.length, LINES_PER_CIRCLE);
    const texts = lines.map((line) => line.text);
    assert.ok(!texts.includes("line 0") && !texts.includes("line 1"));
    assert.equal(texts[0], `line ${LINES_PER_CIRCLE + 1}`);
    assert.ok(texts.includes("line 2"));
  });
});

test("lines belong to one circle and never show in another", async () => {
  await withChat(async ({ port }) => {
    const { people: [alex], circleId: first } = await circleOf(port, ["Alex"]);
    const second = (await api(port, "POST", "/api/circles", { token: alex.token, body: { name: "work" }, status: 201 })).circle.id as string;
    const other = await circleOf(port, ["Zed"], "strangers");
    await say(port, alex, "@Sponti only for the friends", `/api/circles/chat?circle=${first}`);
    await api(port, "POST", `/api/circles/chat?circle=${second}`, { token: alex.token, body: { text: "@Sponti only for work" }, status: 201 });
    await say(port, other.people[0], "@Sponti zed secret line");
    assert.deepEqual((await linesOf(port, alex, first)).map((line) => line.text), ["only for the friends"]);
    assert.deepEqual((await linesOf(port, alex, second)).map((line) => line.text), ["only for work"]);
    assert.deepEqual((await linesOf(port, other.people[0])).map((line) => line.text), ["zed secret line"]);
  });
});

test("only the author can remove a line, and a member sees the taught line as not theirs", async () => {
  await withChat(async ({ port }) => {
    const { people: [alex, bo] } = await circleOf(port, ["Alex", "Bo"]);
    const stranger = (await circleOf(port, ["Zed"], "strangers")).people[0];
    await say(port, alex, "@Sponti alex wrote this");
    const [line] = await linesOf(port, bo);
    assert.equal(line.mine, false);
    await api(port, "DELETE", `/api/sponti/${line.id}`, { token: bo.token, status: 404 });
    await api(port, "DELETE", `/api/sponti/${line.id}`, { token: stranger.token, status: 404 });
    assert.equal((await linesOf(port, alex)).length, 1);
    await api(port, "DELETE", `/api/sponti/${line.id}`, { token: alex.token, status: 204 });
    assert.deepEqual(await linesOf(port, alex), []);
    await api(port, "DELETE", `/api/sponti/${line.id}`, { token: alex.token, status: 404 });
  });
});

test("a Sponti reply takes no reaction, no reply and no edit, and is no unread message for others", async () => {
  await withChat(async ({ port }) => {
    const { people: [alex, bo] } = await circleOf(port, ["Alex", "Bo"]);
    const reply = lastReply(await say(port, alex, "@Sponti a line to keep"));
    await api(port, "POST", `/api/messages/${reply.id}/reactions`, { token: bo.token, body: { emoji: "👍" }, status: 400 });
    await api(port, "POST", "/api/circles/chat", { token: bo.token, body: { text: "hi", replyTo: reply.id }, status: 400 });
    await api(port, "PATCH", `/api/messages/${reply.id}`, { token: alex.token, body: { text: "x" }, status: 403 });
    const summary = await api(port, "GET", "/api/chats", { token: bo.token, status: 200 });
    // Only Alex's own mention message counts for Bo, not Sponti's reply.
    assert.equal(summary.circle.unread, 1);
  });
});

test("Sponti's color is AA on black and white, and its lists are non-empty, short and free of em dashes", () => {
  assert.ok(contrast(hex(SPONTI_COLOR), [0, 0, 0]) >= 4.5);
  assert.ok(contrast(hex(SPONTI_COLOR), [255, 255, 255]) >= 4.5);
  assert.ok(SPONTI_LINES.learned.length >= 8);
  assert.ok(SPONTI_LINES.learned.includes("Sponti learned a new line 🌮"));
  for (const [kind, lines] of Object.entries(SPONTI_LINES)) {
    assert.ok(lines.length > 0, kind);
    for (const line of lines) assert.ok(line.length <= 100 && !line.includes("\u2014"), line);
  }
});

test("spontiLine never hands out the same line twice in a row", () => {
  let previous = spontiLine("learned");
  for (let i = 0; i < 50; i += 1) {
    const next = spontiLine("learned");
    assert.notEqual(next, previous);
    previous = next;
  }
});
