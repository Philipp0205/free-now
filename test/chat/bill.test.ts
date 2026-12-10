import assert from "node:assert/strict";
import test from "node:test";
import { flushChatNotices } from "../../src/chat/chat.js";
import { api, withApp, type AppCtx, type SentPush, testEmail } from "../http.js";

// Fake people only. Alex hosts and posts; Ada and Nia join; Bo is in the circle but never joins; Olli is outside it.

type Person = { token: string; user: { id: string; name: string } };

function withChat(fn: (ctx: AppCtx<SentPush>) => Promise<void>) {
  return withApp(async (ctx) => {
    try {
      await fn(ctx);
    } finally {
      await flushChatNotices(true);
    }
  }, { sent: "envelope" });
}

async function seed(port: number) {
  const start = (name: string, code?: string): Promise<Person> =>
    api(port, "POST", "/api/auth/start", { body: code ? { name, email: testEmail(), code } : { name, email: testEmail() }, status: 201 });
  const alex = await start("Alex");
  const circle = (await api(port, "POST", "/api/circles", { token: alex.token, body: { name: "Friends" }, status: 201 })).circle;
  const ada = await start("Ada", circle.inviteCode);
  const nia = await start("Nia", circle.inviteCode);
  const bo = await start("Bo", circle.inviteCode);
  const olli = await start("Olli");
  await api(port, "POST", "/api/circles", { token: olli.token, body: { name: "Elsewhere" }, status: 201 });
  const social = (await api(port, "POST", "/api/socials", { token: alex.token, body: { note: "Dinner" }, status: 201 })).social;
  for (const guest of [ada, nia]) await api(port, "POST", `/api/socials/${social.id}/reply`, { token: guest.token, body: { reply: "in" }, status: 200 });
  for (const person of [alex, ada, nia, bo]) {
    await api(port, "POST", "/api/push/subscribe", {
      token: person.token,
      body: { endpoint: `https://push.example/${person.user.id}`, keys: { p256dh: "p", auth: "a" } },
      status: 204,
    });
  }
  return { alex, ada, nia, bo, olli, chat: `/api/socials/${social.id}/chat` };
}

const ITEMS = [{ name: "Pizza", amountCents: 1000 }, { name: "Pasta", amountCents: 1001 }, { name: "Wine", amountCents: 2000 }];

const postBill = (port: number, person: Person, chat: string, bill: unknown, status = 201) =>
  api(port, "POST", chat, { token: person.token, body: { bill }, status });

const billOf = async (port: number, person: Person, chat: string) => {
  const line = (await api(port, "GET", chat, { token: person.token })).chat.messages.find((m: any) => m.bill);
  return { id: line.id as string, bill: line.bill, text: line.text as string };
};

const claim = (port: number, person: Person, id: string, item: unknown, userId?: string, status = 200) =>
  api(port, "POST", `/api/messages/${id}/bill-claim`, { token: person.token, body: { item, userId }, status });

test("an even bill splits among the people going, leftover cents to the first", async () => {
  await withChat(async ({ port }) => {
    const { ada, nia, chat } = await seed(port);
    const made = await postBill(port, ada, chat, { mode: "even", items: ITEMS, tipCents: 0, currency: "EUR" });
    const line = made.chat.messages.at(-1);
    assert.equal(line.text, "Bill");
    assert.equal(line.bill.totalCents, 4001);
    assert.deepEqual(line.bill.shares.map((s: any) => [s.name, s.cents]), [["Alex", 1334], ["Ada", 1334], ["Nia", 1333]]);
    assert.equal(line.bill.payer.name, "Ada");
    assert.deepEqual(line.bill.mine, { cents: 1334, paid: true });
    const seen = (await billOf(port, nia, chat)).bill;
    assert.deepEqual(seen.mine, { cents: 1333, paid: false });
    assert.equal(seen.unassignedCents, 0);
  });
});

test("an even bill can leave people out and drops anyone not going", async () => {
  await withChat(async ({ port }) => {
    const { alex, ada, bo, chat } = await seed(port);
    await postBill(port, alex, chat, { mode: "even", items: ITEMS, tipCents: 100, currency: "EUR", people: [alex.user.id, ada.user.id, bo.user.id] });
    const { bill } = await billOf(port, alex, chat);
    assert.deepEqual(bill.shares.map((s: any) => s.name), ["Alex", "Ada"]);
    assert.equal(bill.shares[0].cents + bill.shares[1].cents, 4101);
    await postBill(port, alex, chat, { mode: "even", items: ITEMS, tipCents: 0, currency: "EUR", people: [bo.user.id] }, 400);
  });
});

test("posting rules: only people going, valid items, and event chats only", async () => {
  await withChat(async ({ port }) => {
    const { alex, bo, olli, chat } = await seed(port);
    const good = { mode: "items", items: ITEMS, tipCents: 0, currency: "EUR" };
    await postBill(port, bo, chat, good, 403);
    await postBill(port, olli, chat, good, 404);
    await postBill(port, alex, chat, { ...good, items: [] }, 400);
    await postBill(port, alex, chat, { ...good, items: [{ name: "", amountCents: 5 }] }, 400);
    await postBill(port, alex, chat, { ...good, items: [{ name: "x", amountCents: 0 }] }, 400);
    await postBill(port, alex, chat, { ...good, items: [{ name: "x", amountCents: 1_000_001 }] }, 400);
    await postBill(port, alex, chat, { ...good, items: Array.from({ length: 61 }, () => ({ name: "x", amountCents: 1 })) }, 400);
    await postBill(port, alex, chat, { ...good, tipCents: -1 }, 400);
    await postBill(port, alex, chat, { ...good, mode: "nope" }, 400);
    await api(port, "POST", "/api/circles/chat", { token: alex.token, body: { bill: good }, status: 400 });
  });
});

test("assign mode: claims, a shared item, tip, unassigned and the invariant", async () => {
  await withChat(async ({ port }) => {
    const { alex, ada, nia, chat } = await seed(port);
    await postBill(port, alex, chat, { mode: "items", items: ITEMS, tipCents: 400, currency: "EUR" });
    const { id, bill } = await billOf(port, ada, chat);
    assert.equal(bill.unassignedCents, 4401);
    await claim(port, ada, id, 0);
    await claim(port, nia, id, 1);
    await claim(port, nia, id, 2);
    const shared = (await claim(port, ada, id, 2)).bill;
    const total = shared.shares.reduce((sum: number, s: any) => sum + s.cents, 0) + shared.unassignedCents;
    assert.equal(total, 4401);
    assert.equal(shared.unassignedCents, 0);
    assert.deepEqual(shared.items[2].claimers.map((c: any) => c.name), ["Ada", "Nia"]);
    assert.equal(shared.items[2].mine, true);
    assert.deepEqual(shared.mine, { cents: 2200, paid: false });
    assert.equal(shared.shares.find((s: any) => s.name === "Nia").cents, 2201);
    const untoggled = (await claim(port, ada, id, 2)).bill;
    assert.deepEqual(untoggled.items[2].claimers.map((c: any) => c.name), ["Nia"]);
    // The poster assigns for someone else; others cannot.
    await claim(port, alex, id, 0, nia.user.id);
    await claim(port, ada, id, 0, nia.user.id, 403);
    await claim(port, alex, id, 9, undefined, 400);
    const after = (await billOf(port, alex, chat)).bill;
    assert.deepEqual(after.items[0].claimers.map((c: any) => c.name), ["Ada", "Nia"]);
  });
});

test("claims and paid are refused for people not in the bill, and outsiders cannot see it", async () => {
  await withChat(async ({ port }) => {
    const { alex, ada, bo, olli, chat } = await seed(port);
    await postBill(port, alex, chat, { mode: "items", items: ITEMS, tipCents: 0, currency: "EUR" });
    const { id } = await billOf(port, alex, chat);
    await claim(port, bo, id, 0, undefined, 403);
    await claim(port, alex, id, 0, bo.user.id, 403);
    await claim(port, olli, id, 0, undefined, 404);
    await api(port, "GET", chat, { token: olli.token, status: 404 });
    const paid = (person: Person, userId: string, status: number) =>
      api(port, "POST", `/api/messages/${id}/bill-paid`, { token: person.token, body: { userId, paid: true }, status });
    await paid(ada, ada.user.id, 403);
    await paid(bo, ada.user.id, 403);
    await paid(olli, ada.user.id, 404);
    await paid(alex, bo.user.id, 400);
    await paid(alex, alex.user.id, 400);
  });
});

test("the poster marks paid and unpaid, and the payer links follow the viewer's visibility", async () => {
  await withChat(async ({ port }) => {
    const { alex, ada, chat } = await seed(port);
    await api(port, "PATCH", "/api/me", { token: alex.token, body: { paymentUrl: "https://paypal.me/AlexPays", weroEmail: "alex@example.test" }, status: 200 });
    await postBill(port, alex, chat, { mode: "even", items: [{ name: "Pizza", amountCents: 3000 }], tipCents: 0, currency: "EUR" });
    const { id, bill } = await billOf(port, ada, chat);
    assert.deepEqual(bill.mine, { cents: 1000, paid: false });
    assert.equal(bill.payer.paypalUrl, "https://www.paypal.me/AlexPays/10.00EUR");
    assert.equal(bill.payer.weroEmail, "alex@example.test");
    assert.equal((await billOf(port, alex, chat)).bill.payer.paypalUrl, null);
    const marked = await api(port, "POST", `/api/messages/${id}/bill-paid`, { token: alex.token, body: { userId: ada.user.id, paid: true }, status: 200 });
    assert.equal(marked.bill.shares.find((s: any) => s.name === "Ada").paid, true);
    assert.equal((await billOf(port, ada, chat)).bill.mine.paid, true);
    const undone = await api(port, "POST", `/api/messages/${id}/bill-paid`, { token: alex.token, body: { userId: ada.user.id, paid: false }, status: 200 });
    assert.equal(undone.bill.shares.find((s: any) => s.name === "Ada").paid, false);
  });
});

test("posting a bill pings the others in it, once, into the event chat", async () => {
  await withChat(async ({ port, sent }) => {
    const { alex, ada, nia, chat } = await seed(port);
    await postBill(port, alex, chat, { mode: "even", items: ITEMS, tipCents: 0, currency: "EUR", people: [alex.user.id, ada.user.id] });
    await flushChatNotices(true);
    const pushes = sent.filter((item) => item.payload.body.includes("posted a bill"));
    assert.equal(pushes.length, 1);
    assert.ok(pushes[0].endpoint.endsWith(ada.user.id));
    assert.ok(pushes[0].payload.body.includes("€40.01"));
    assert.ok(!sent.some((item) => item.endpoint.endsWith(nia.user.id) && item.payload.body.includes("posted a bill")));
  });
});

test("someone in the chat but not in the bill sees only the total, not who owes what", async () => {
  await withChat(async ({ port }) => {
    const { alex, bo, chat } = await seed(port);
    await postBill(port, alex, chat, { mode: "items", items: ITEMS, tipCents: 100, currency: "EUR" });
    const { bill } = await billOf(port, bo, chat);
    assert.equal(bill.totalCents, 4101);
    assert.deepEqual(bill.items, []);
    assert.deepEqual(bill.shares, []);
    assert.equal(bill.mine, null);
    assert.equal(bill.payer.weroEmail, null);
    assert.equal(bill.payer.paypalUrl, null);
  });
});
