import assert from "node:assert/strict";
import test from "node:test";
import { flushChatNotices } from "../../src/chat/chat.js";
import { api, withApp, type AppCtx, type SentPush, testEmail } from "../http.js";

// Fake people only. Push goes to a recorder, the db is in memory.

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

async function circleOf(port: number, names: string[]) {
  const [first, ...rest] = names;
  const host: Person = await api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name: first }, status: 201 });
  const created = await api(port, "POST", "/api/circles", { token: host.token, body: { name: "friends" }, status: 201 });
  const people: Person[] = [host];
  for (const name of rest) {
    people.push(await api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name, code: created.circle.inviteCode }, status: 201 }));
  }
  for (const person of people) {
    await api(port, "POST", "/api/push/subscribe", {
      token: person.token,
      body: { endpoint: `https://push.example/${person.user.id}`, keys: { p256dh: "p", auth: "a" } },
      status: 204,
    });
  }
  return people;
}

const topicPushes = (sent: SentPush[], person: Person) => sent.filter((item) => item.endpoint.includes(person.user.id) && item.payload.url.includes("topic="));

test("a topic stays out of the circle thread, shows as a card, and pushes only its people", async () => {
  await withChat(async ({ port, sent }) => {
    const [alex, ada, nia] = await circleOf(port, ["Alex", "Ada", "Nia"]);
    sent.length = 0;
    const made = await api(port, "POST", "/api/circles/chat/topics", { token: alex.token, body: { title: "Trip", text: "where to?" }, status: 201 });
    const id = made.chat.topic.id as string;
    assert.equal(topicPushes(sent, ada).length, 1);
    assert.equal(topicPushes(sent, nia).length, 1);
    assert.equal(topicPushes(sent, alex).length, 0);
    assert.match(topicPushes(sent, ada)[0].payload.url, new RegExp(`^/\\?chat=circle&topic=${id}`));

    await api(port, "POST", `/api/topics/${id}/follow`, { token: nia.token, body: { following: false }, status: 200 });
    sent.length = 0;
    await api(port, "POST", `/api/topics/${id}/chat`, { token: ada.token, body: { text: "lisbon" }, status: 201 });
    assert.equal(topicPushes(sent, alex).length, 1, "the starter hears the reply");
    assert.equal(topicPushes(sent, nia).length, 0, "someone who left does not");
    assert.equal(topicPushes(sent, ada).length, 0, "not the sender");

    const circle = (await api(port, "GET", "/api/circles/chat", { token: nia.token })).chat;
    assert.equal(circle.messages.some((m: { text: string }) => m.text === "lisbon" || m.text === "where to?"), false);
    assert.equal(circle.topics.length, 1);
    assert.equal(circle.topics[0].replyCount, 1);
    assert.deepEqual(circle.topics[0].lastReply, { name: "Ada", text: "lisbon" });
    assert.equal(circle.topics[0].unread, 2);
    assert.equal(circle.topics[0].participants.length, 2);

    const read = (await api(port, "GET", `/api/topics/${id}/chat`, { token: nia.token })).chat;
    assert.equal(read.messages.length, 2);
    assert.equal(read.topic.following, false);
    const again = (await api(port, "GET", "/api/circles/chat", { token: nia.token })).chat;
    assert.equal(again.topics[0].unread, 0);
  });
});

test("a topic can start from a circle message and checks its input", async () => {
  await withChat(async ({ port }) => {
    const [alex, ada] = await circleOf(port, ["Alex", "Ada"]);
    const said = await api(port, "POST", "/api/circles/chat", { token: alex.token, body: { text: "pizza?" }, status: 201 });
    const sourceId = said.chat.messages[0].id as string;
    await api(port, "POST", "/api/circles/chat/topics", { token: ada.token, body: { title: "", text: "x" }, status: 400 });
    await api(port, "POST", "/api/circles/chat/topics", { token: ada.token, body: { title: "x".repeat(81), text: "x" }, status: 400 });
    await api(port, "POST", "/api/circles/chat/topics", { token: ada.token, body: { title: "Food" }, status: 400 });
    const made = await api(port, "POST", "/api/circles/chat/topics", { token: ada.token, body: { title: "Food", text: "yes", fromMessageId: sourceId }, status: 201 });
    assert.equal(made.chat.messages[0].replyTo.text, "pizza?");
    const outsider: Person = await api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name: "Zed" }, status: 201 });
    await api(port, "POST", "/api/circles", { token: outsider.token, body: { name: "other" }, status: 201 });
    await api(port, "GET", `/api/topics/${made.chat.topic.id}/chat`, { token: outsider.token, status: 404 });
  });
});
