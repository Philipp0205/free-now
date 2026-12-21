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
      canManageEvent: () => false, audiencePlace: nothing, euro: nothing, linkify: nothing,
    }) as () => Node;
    const texts = (node: Node): string[] => [node.attrs.text || "", ...node.children.flatMap(texts)];
    assert.ok(texts(draw()).includes("Friends + Climbing"));
  });
});
