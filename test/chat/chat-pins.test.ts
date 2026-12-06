import assert from "node:assert/strict";
import test from "node:test";
import { flushChatNotices } from "../../src/chat/chat.js";
import { api, withApp, testEmail } from "../http.js";

// Fake people only. The db is in memory.

type Person = { token: string; user: { id: string; name: string } };
type Msg = { id: string; text: string; system: boolean };

async function circleOf(port: number, names: string[]) {
  const [first, ...rest] = names;
  const host: Person = await api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name: first }, status: 201 });
  const created = await api(port, "POST", "/api/circles", { token: host.token, body: { name: "friends" }, status: 201 });
  const people: Person[] = [host];
  for (const name of rest) {
    people.push(await api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name, code: created.circle.inviteCode }, status: 201 }));
  }
  return people;
}

const say = async (port: number, person: Person, text: string): Promise<string> => {
  const posted = await api(port, "POST", "/api/circles/chat", { token: person.token, body: { text }, status: 201 });
  return (posted.chat.messages as Msg[]).find((item) => item.text === text)!.id;
};
const pin = (port: number, person: Person, id: string, status = 200) => api(port, "PUT", `/api/messages/${id}/pin`, { token: person.token, status });
const unpin = (port: number, person: Person, id: string, status = 200) => api(port, "DELETE", `/api/messages/${id}/pin`, { token: person.token, status });
const pinsOf = async (port: number, person: Person): Promise<string[]> => (await api(port, "GET", "/api/circles/chat", { token: person.token })).chat.pins;

test("pin and unpin are idempotent, newest pin first, and others see them", async () => {
  await withApp(async ({ port }) => {
    try {
      const [alex, ada] = await circleOf(port, ["Alex", "Ada"]);
      const one = await say(port, alex, "first");
      const two = await say(port, alex, "second");
      assert.deepEqual(await pinsOf(port, ada), []);

      assert.deepEqual(await pin(port, ada, one), { messageId: one, pinned: true });
      await pin(port, ada, one);
      await pin(port, alex, two);
      assert.deepEqual(await pinsOf(port, ada), [two, one], "newest first, no duplicate");
      const lines = (await api(port, "GET", "/api/circles/chat", { token: ada.token })).chat.messages.filter((item: Msg) => item.system);
      assert.deepEqual(lines.map((item: Msg) => item.text), ["Ada pinned a message", "Alex pinned a message"], "a repeat adds no line");

      assert.deepEqual(await unpin(port, alex, one), { messageId: one, pinned: false });
      await unpin(port, alex, one);
      assert.deepEqual(await pinsOf(port, alex), [two]);
    } finally {
      await flushChatNotices(true);
    }
  });
});

test("only the chat's people can pin, and only real person messages", async () => {
  await withApp(async ({ port }) => {
    try {
      const [alex] = await circleOf(port, ["Alex", "Ada"]);
      const outsider: Person = await api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name: "Out" }, status: 201 });
      await api(port, "POST", "/api/circles", { token: outsider.token, body: { name: "other" }, status: 201 });
      const id = await say(port, alex, "hi");
      await pin(port, outsider, id, 404);
      await unpin(port, outsider, id, 404);
      await pin(port, alex, "no-such-message", 404);
      await api(port, "PUT", `/api/messages/${id}/pin`, { status: 401 });
      assert.deepEqual(await pinsOf(port, alex), []);
    } finally {
      await flushChatNotices(true);
    }
  });
});

test("deleting a pinned message drops its pin, and pins stay in their own chat", async () => {
  await withApp(async ({ port }) => {
    try {
      const [alex, ada] = await circleOf(port, ["Alex", "Ada"]);
      const keep = await say(port, alex, "keep");
      const gone = await say(port, ada, "gone");
      await pin(port, alex, keep);
      await pin(port, alex, gone);
      await api(port, "DELETE", `/api/messages/${gone}`, { token: ada.token, status: 204 });
      assert.deepEqual(await pinsOf(port, alex), [keep]);
      await api(port, "PUT", `/api/messages/${gone}/pin`, { token: alex.token, status: 404 });

      const social = await api(port, "POST", "/api/socials", { token: alex.token, body: { note: "Coffee" }, status: 201 });
      const sid = social.social.id;
      await api(port, "POST", `/api/socials/${sid}/reply`, { token: ada.token, body: { reply: "in" }, status: 200 });
      const posted = await api(port, "POST", `/api/socials/${sid}/chat`, { token: ada.token, body: { text: "event hello" }, status: 201 });
      const eventMsg = posted.chat.messages.find((item: Msg) => item.text === "event hello").id;
      await pin(port, alex, eventMsg);
      const eventChat = await api(port, "GET", `/api/socials/${sid}/chat`, { token: alex.token });
      assert.deepEqual(eventChat.chat.pins, [eventMsg]);
      assert.deepEqual(await pinsOf(port, alex), [keep], "the circle chat does not list the event's pin");
    } finally {
      await flushChatNotices(true);
    }
  });
});
