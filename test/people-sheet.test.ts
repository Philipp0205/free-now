import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { cardCrowd } from "../public/js/map-pin.js";
import { attendanceText, GUEST_COPY } from "../public/js/plans/guest-copy.js";
import { api, testEmail, withApp } from "./http.js";

test("people sheet groups real replies and identifies their guests", async () => {
  await withApp(async ({ port }) => {
    const host = await api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name: "Hana" }, status: 201 });
    const { circle } = await api(port, "POST", "/api/circles", { token: host.token, body: { name: "Friends" }, status: 201 });
    const join = (name: string) => api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name, code: circle.inviteCode }, status: 201 });
    const alex = await join("Alex");
    const bea = await join("Bea");
    const { plan } = await api(port, "POST", "/api/plans", { token: host.token, body: { note: "Picnic" }, status: 201 });
    await api(port, "POST", `/api/plans/${plan.id}/reply`, { token: alex.token, body: { reply: "in", guests: 2 }, status: 200 });
    await api(port, "POST", `/api/plans/${plan.id}/reply`, { token: bea.token, body: { reply: "maybe" }, status: 200 });
    const item = (await api(port, "GET", "/api/plans", { token: host.token, status: 200 })).plans.find((p: { id: string }) => p.id === plan.id);
    const source = fs.readFileSync("public/js/event-sheets.js", "utf8");
    const start = source.indexOf("export function peopleLists(");
    const end = source.indexOf("/** A bottom sheet", start);
    assert.ok(start >= 0 && end > start);
    type Node = { attrs: { class?: string; text?: string }; children: Node[] };
    const draw = vm.runInNewContext(`${source.slice(start, end).replace("export function", "function")}\npeopleLists`, {
      cardCrowd, attendanceText, GUEST_COPY,
      MAYBE_COPY: { group: "Maybe" },
      el: (_tag: string, attrs: Node["attrs"] = {}, children: Node[] = []) => ({ attrs, children: children.filter(Boolean) }),
      planReplyLine: (person: { name: string; reply: string }) => `${person.name} is ${person.reply === "maybe" ? "maybe" : "in"}`,
      guestDetailRow: (text: string) => ({ attrs: { text }, children: [] }),
      circleCountsLine: () => null,
    }) as (kind: string, item: unknown, over: boolean, showGuests: boolean) => Node[];
    const texts = (node: Node): string[] => [node.attrs.text || "", ...node.children.flatMap(texts)];
    const shown = draw("plan", item, false, true).filter(Boolean).flatMap(texts);
    assert.ok(shown.includes("4 coming"));
    assert.ok(shown.includes("Hana · host"));
    assert.ok(shown.includes("Alex is in · +2 guests"));
    assert.ok(shown.includes("Maybe"));
    assert.ok(shown.includes("Bea is maybe"));
    assert.ok(!draw("plan", item, false, false).filter(Boolean).flatMap(texts).includes("Alex is in · +2 guests"));
  });
});
