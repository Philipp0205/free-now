import assert from "node:assert/strict";
import test from "node:test";
import { flushChatNotices } from "../src/chat/chat.js";
import { api, testEmail, withApp } from "./http.js";

test("event chat and social edits alert only joining people while All retains quiet activity", async () => {
  await withApp(async (ctx) => {
    try {
      const people = [];
      const host = (await api(ctx, "POST", "/api/auth/start", { body: { name: "Host", email: testEmail() }, status: 201 })).json;
      const circle = (await api(ctx, "POST", "/api/circles", { token: host.token, body: { name: "Friends" }, status: 201 })).json.circle;
      for (const name of ["In", "Maybe", "No", "Silent"]) {
        const person = (await api(ctx, "POST", "/api/auth/start", { body: { name, email: testEmail(), code: circle.inviteCode }, status: 201 })).json;
        people.push(person);
      }
      for (const person of [host, ...people]) {
        await api(ctx, "POST", "/api/push/subscribe", { token: person.token, body: {
          endpoint: `https://push.example/${person.user.id}`, keys: { p256dh: "p", auth: "a" },
        }, status: 204 });
        await api(ctx, "POST", "/api/notifications/read", { token: person.token, body: {}, status: 204 });
      }
      for (const kind of ["plans", "socials"]) {
        const result = await api(ctx, "POST", `/api/${kind}`, { token: host.token, body: { note: `Test ${kind}` }, status: 201 });
        const id = result.json[kind === "plans" ? "plan" : "social"].id;
        for (const person of people) {
          const listed = (await api(ctx, "GET", "/api/notifications", { token: person.token })).json.notifications;
          assert.ok(listed.some((note: { refId: string }) => note.refId === id), "discovery alert reaches everyone");
          assert.ok(ctx.sent.some((item) => item.endpoint.endsWith(person.user.id) && item.payload.tag.includes(id)), "discovery push reaches everyone");
        }
        for (const [index, reply] of ["in", "maybe", "declined"].entries()) {
          await api(ctx, "POST", `/api/${kind}/${id}/reply`, { token: people[index].token, body: { reply }, status: 200 });
        }
        for (const person of [host, ...people]) await api(ctx, "POST", "/api/notifications/read", { token: person.token, body: {}, status: 204 });
        ctx.sent.length = 0;
        if (kind === "socials") {
          await api(ctx, "PATCH", `/api/${kind}/${id}`, { token: host.token, body: { place: "Cafe" }, status: 200 });
          for (const [index, person] of people.entries()) {
            const normal = (await api(ctx, "GET", "/api/notifications", { token: person.token })).json;
            const all = (await api(ctx, "GET", "/api/notifications?all=1", { token: person.token })).json;
            const has = (notes: Array<{ kind: string; refId: string }>) => notes.some((n) => n.kind === "plan-change" && n.refId === id);
            assert.equal(has(normal.notifications), index < 2, `${kind} normal ${index}`);
            assert.equal(has(all.notifications), true, `${kind} all ${index}`);
            assert.equal(Boolean(normal.unreadByCircle[circle.id]), index < 2, "quiet activity does not badge");
            assert.equal(ctx.sent.some((item) => item.endpoint.endsWith(person.user.id) && item.payload.tag.includes("plan-change")), index < 2);
          }
        }
        await api(ctx, "POST", `/api/${kind}/${id}/chat`, { token: host.token, body: { text: "Hello friends" }, status: 201 });
        await flushChatNotices(true);
        for (const [index, person] of people.entries()) {
          const normal = (await api(ctx, "GET", "/api/notifications", { token: person.token })).json.notifications;
          const all = (await api(ctx, "GET", "/api/notifications?all=1", { token: person.token })).json.notifications;
          const chat = (notes: Array<{ kind: string; refId: string }>) => notes.some((n) => n.kind === "chat" && n.refId === `${kind === "plans" ? "plan" : "social"}:${id}`);
          assert.equal(chat(normal), index < 2);
          assert.equal(chat(all), true);
        }
      }
    } finally {
      await flushChatNotices(true);
    }
  }, { sent: "envelope" });
});

test("reminders alert and push unanswered and maybe guests, but not those in or declined", async () => {
  await withApp(async (ctx) => {
    const host = (await api(ctx, "POST", "/api/auth/start", { body: { name: "Host", email: testEmail() }, status: 201 })).json;
    const circle = (await api(ctx, "POST", "/api/circles", { token: host.token, body: { name: "Friends" }, status: 201 })).json.circle;
    const people = [];
    for (const name of ["Silent", "Maybe", "In", "No"]) {
      const person = (await api(ctx, "POST", "/api/auth/start", { body: { name, email: testEmail(), code: circle.inviteCode }, status: 201 })).json;
      people.push(person);
      await api(ctx, "POST", "/api/push/subscribe", { token: person.token, body: {
        endpoint: `https://push.example/${person.user.id}`, keys: { p256dh: "p", auth: "a" },
      }, status: 204 });
    }
    const plan = (await api(ctx, "POST", "/api/plans", { token: host.token, body: { note: "Dinner" }, status: 201 })).json.plan;
    for (const [index, reply] of [[1, "maybe"], [2, "in"], [3, "declined"]] as const) {
      await api(ctx, "POST", `/api/plans/${plan.id}/reply`, { token: people[index].token, body: { reply }, status: 200 });
    }
    for (const person of people) await api(ctx, "POST", "/api/notifications/read", { token: person.token, body: {}, status: 204 });
    ctx.sent.length = 0;
    await api(ctx, "POST", `/api/plans/${plan.id}/remind`, { token: host.token, body: {}, status: 200 });
    for (const [index, person] of people.entries()) {
      const result = (await api(ctx, "GET", "/api/notifications", { token: person.token })).json;
      const reminder = result.notifications.find((note: { kind: string; refId: string }) => note.kind === "plan-remind" && note.refId === plan.id);
      assert.equal(Boolean(reminder), index < 2);
      assert.equal(Boolean(result.unreadByCircle[circle.id]), index < 2);
      assert.equal(ctx.sent.some((item) => item.endpoint.endsWith(person.user.id) && item.payload.tag === `plan-remind:${plan.id}`), index < 2);
    }
  }, { sent: "envelope" });
});

test("removal uses the reply before blocking, and leaves silent and declined guests quiet", async () => {
  await withApp(async (ctx) => {
    const host = (await api(ctx, "POST", "/api/auth/start", { body: { name: "Host", email: testEmail() }, status: 201 })).json;
    const circle = (await api(ctx, "POST", "/api/circles", { token: host.token, body: { name: "Friends" }, status: 201 })).json.circle;
    const people = [];
    for (const name of ["In", "Maybe", "No", "Silent"]) {
      const person = (await api(ctx, "POST", "/api/auth/start", { body: { name, email: testEmail(), code: circle.inviteCode }, status: 201 })).json;
      people.push(person);
      await api(ctx, "POST", "/api/push/subscribe", { token: person.token, body: {
        endpoint: `https://push.example/${person.user.id}`, keys: { p256dh: "p", auth: "a" },
      }, status: 204 });
    }
    for (const kind of ["plans", "socials"]) {
      const made = await api(ctx, "POST", `/api/${kind}`, { token: host.token, body: { note: kind }, status: 201 });
      const id = made.json[kind === "plans" ? "plan" : "social"].id;
      for (const [index, reply] of ["in", "maybe", "declined"].entries()) {
        await api(ctx, "POST", `/api/${kind}/${id}/reply`, { token: people[index].token, body: { reply }, status: 200 });
      }
      ctx.sent.length = 0;
      for (const [index, person] of people.entries()) {
        await api(ctx, "DELETE", `/api/${kind}/${id}/people/${person.user.id}`, { token: host.token, status: 204 });
        const pushed = ctx.sent.some((item) => item.endpoint.endsWith(person.user.id) && item.payload.title === "Removed");
        assert.equal(pushed, index < 2, `${kind} removal ${index}`);
        const all = (await api(ctx, "GET", "/api/notifications?all=1", { token: person.token })).json.notifications;
        const removal = all.find((note: { kind: string; refId: string }) => note.kind === "removed" && note.refId === id);
        assert.equal(removal.joining, index < 2);
      }
    }
  }, { sent: "envelope" });
});
