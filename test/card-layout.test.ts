import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { api, testEmail, withApp } from "./http.js";

test("shared plan circle names appear in details opened from a card", async () => {
  await withApp(async ({ port }) => {
    const host = await api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name: "Hana" }, status: 201 });
    const friends = (await api(port, "POST", "/api/circles", { token: host.token, body: { name: "Friends" }, status: 201 })).circle;
    const climbing = (await api(port, "POST", "/api/circles", { token: host.token, body: { name: "Climbing" }, status: 201 })).circle;
    const made = (await api(port, "POST", `/api/plans?circle=${friends.id}`, { token: host.token, body: { note: "Picnic" }, status: 201 })).plan;
    await api(port, "PATCH", `/api/plans/${made.id}?circle=${friends.id}`, { token: host.token, body: { circleIds: [friends.id, climbing.id] }, status: 200 });
    const item = (await api(port, "GET", `/api/plans?circle=${friends.id}`, { token: host.token, status: 200 })).plans.find((p: { id: string }) => p.id === made.id);
    const source = fs.readFileSync("public/js/event-sheets.js", "utf8");
    const sheet = source.slice(source.indexOf("export function eventDetailSheet()"), source.indexOf("export function openArrivalPicker"));
    const circles = source.slice(source.indexOf("export function planCirclesLine("), source.indexOf("/** The Repeats picker"));
    type Node = { attrs: { class?: string; text?: string }; children: Node[] };
    const nothing = () => null;
    const draw = vm.runInNewContext(`${sheet.replace("export function", "function")}\n${circles.replace("export function", "function")}\neventDetailSheet`, {
      state: { eventDetail: { kind: "plan", from: "" }, me: { user: host.user } },
      eventDetailItem: () => item,
      el: (_tag: string, attrs: Node["attrs"] = {}, children: Node[] = []) => ({ attrs, children: children.filter(Boolean) }),
      closeSheet: nothing, detailClose: nothing, planGradientClass: () => "", detailWhen: () => "",
      cardCrowd: () => ({ people: [], maybe: [], cant: [] }), planReplyLine: nothing, replyLine: nothing,
      momentBlock: nothing, mapCircleLine: nothing, privateMarker: nothing, categoryChip: nothing, repeatMarker: nothing,
      eventPhoto: nothing, hostPhotoRow: nothing, editButton: nothing, detailLink: nothing, deliveryLine: nothing, liveToggle: nothing,
      detailActions: nothing, guestSelect: nothing, proposalsBlock: nothing, canProposeDate: () => false,
      attendanceText: () => "", circleCountsLine: nothing, paySection: nothing, paidList: nothing,
      peopleLists: () => [],
      canManageEvent: () => false, audiencePlace: nothing, euro: nothing, linkify: nothing,
      HOST_TRANSFER_COPY: { transfer: "", request: "", cancelRequest: "" }, openHostTransfer: nothing, toggleHostRequest: nothing,
    }) as () => Node;
    const texts = (node: Node): string[] => [node.attrs.text || "", ...node.children.flatMap(texts)];
    assert.ok(texts(draw()).includes("Friends + Climbing"));
  });
});

test("event cards keep joined people in the avatar header, not a duplicate names row", async () => {
  await withApp(async ({ port }) => {
    const host = await api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name: "Hana" }, status: 201 });
    const { circle } = await api(port, "POST", "/api/circles", { token: host.token, body: { name: "Friends" }, status: 201 });
    const guest = await api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name: "Bea", code: circle.inviteCode }, status: 201 });
    const plan = (await api(port, "POST", `/api/plans?circle=${circle.id}`, { token: host.token, body: { note: "Picnic" }, status: 201 })).plan;
    await api(port, "POST", `/api/plans/${plan.id}/reply?circle=${circle.id}`, { token: guest.token, body: { reply: "in" }, status: 200 });
    const item = (await api(port, "GET", `/api/plans?circle=${circle.id}`, { token: host.token, status: 200 })).plans.find((p: { id: string }) => p.id === plan.id);
    const source = fs.readFileSync("public/js/cards.js", "utf8");
    type Node = { attrs: { class?: string; text?: string }; children: Node[] };
    const cardCode = (name: string, startText: string, endText: string) => {
      const start = source.indexOf(startText);
      const end = source.indexOf(endText, start);
      assert.ok(start >= 0 && end > start, `${name} source is present`);
      return source.slice(start, end).replace("export function", "function");
    };
    const card = (name: string, code: string, item: unknown) => {
      const draw = vm.runInNewContext(`${code}\n${name}`, {
        state: { focusSocial: null, focusPlan: null, cardMenu: null, me: { user: { id: host.user.id } } },
        eventIsNow: () => false, appTz: () => "UTC", openEventDetail: () => {},
        planGradientClass: () => "", cardOverflow: () => null, socialWhen: () => "Now", socialEndedWhen: () => "Now", planTime: () => "19:00",
        endedLabel: () => null, removedNote: () => null, placeLine: () => null, eventPhoto: () => null,
        chatRow: () => null, cardActions: () => null, momentChip: () => null, planDescription: () => null,
        replySummary: () => ({ attrs: { class: "who-row" }, children: [] }),
        planReplySummary: () => ({ attrs: { class: "who-row" }, children: [] }),
        cardHeader: (_kind: string, value: { creator: unknown; joined: unknown[] }) => ({
          attrs: { class: "card-header" },
          children: [{
            attrs: { class: "avatars" },
            children: [value.creator, ...value.joined].map(() => ({ attrs: { class: "avatar" }, children: [] })),
          }],
        }),
        cardMeta: (text: string) => ({ attrs: { class: "card-meta" }, children: [{ attrs: { text }, children: [] }] }),
        el: (_tag: string, attrs: Node["attrs"] = {}, children: Node[] = []) => ({ attrs, children: children.filter(Boolean) }),
      }) as (value: unknown) => Node;
      return draw(item);
    };
    const hasClass = (node: Node, name: string): boolean =>
      node.attrs.class?.split(/\s+/).includes(name) === true || node.children.some((child) => hasClass(child, name));
    const countClass = (node: Node, name: string): number =>
      Number(node.attrs.class?.split(/\s+/).includes(name) === true) + node.children.reduce((sum, child) => sum + countClass(child, name), 0);

    const planCard = card("planCard", cardCode("planCard", "export function planCard(", "/**\n * One line for the compact Now list"), item);
    assert.equal(hasClass(planCard, "who-row"), false);
    assert.ok(countClass(planCard, "avatar") > 1, "host and joined friend remain in the avatar stack");
  });
});
