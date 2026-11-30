import assert from "node:assert/strict";
import { test } from "node:test";
import { type CircleCountInput, groupJoinedByCircle } from "../src/social/circle-counts.js";

const LINKED = [
  { id: "home", name: "Friends" },
  { id: "b", name: "Climbing" },
  { id: "c", name: "Wine lovers" },
];

function input(over: Partial<CircleCountInput>): CircleCountInput {
  return {
    linked: LINKED,
    viewerCircleIds: ["home", "b", "c"],
    hostId: "host",
    joins: [],
    memberOf: new Map([["host", ["home"]]]),
    ...over,
  };
}

const members = (entries: Record<string, string[]>) => new Map(Object.entries(entries));

test("only people who are In count, the host included, maybe and declined do not", () => {
  const groups = groupJoinedByCircle(input({
    joins: [
      { id: "u1", reply: "coming" },
      { id: "u2", reply: "maybe" },
      { id: "u3", reply: "declined" },
      { id: "u4", reply: "join" },
    ],
    memberOf: members({ host: ["home"], u1: ["home"], u2: ["home"], u3: ["b"], u4: ["b"] }),
  }));
  assert.deepEqual(groups, [{ id: "home", name: "Friends", count: 2 }, { id: "b", name: "Climbing", count: 1 }]);
});

test("someone in several linked circles counts once, under home if they are in it", () => {
  const groups = groupJoinedByCircle(input({
    joins: [{ id: "u1", reply: "coming" }],
    memberOf: members({ host: ["home"], u1: ["c", "b", "home"] }),
  }));
  assert.deepEqual(groups, [{ id: "home", name: "Friends", count: 2 }]);
});

test("without home, the earliest linked circle the viewer shares wins", () => {
  const groups = groupJoinedByCircle(input({
    viewerCircleIds: ["b", "c"],
    joins: [{ id: "u1", reply: "coming" }],
    memberOf: members({ host: ["home"], u1: ["c", "b"] }),
  }));
  assert.deepEqual(groups, [{ id: "b", name: "Climbing", count: 1 }, { id: null, name: "others", count: 1 }]);
});

test("a circle the viewer is not in is never named, its people go to others", () => {
  const groups = groupJoinedByCircle(input({
    viewerCircleIds: ["home"],
    joins: [{ id: "u1", reply: "coming" }, { id: "u2", reply: "coming" }, { id: "u3", reply: "coming" }, { id: "u4", reply: "coming" }],
    memberOf: members({ host: ["home"], u1: ["home"], u2: ["b"], u3: ["c"], u4: ["b", "home"] }),
  }));
  assert.deepEqual(groups, [{ id: "home", name: "Friends", count: 3 }, { id: null, name: "others", count: 2 }]);
  assert.ok(!JSON.stringify(groups).includes("Climbing"));
  assert.ok(!JSON.stringify(groups).includes("Wine lovers"));
});

test("one linked circle gives nothing", () => {
  assert.deepEqual(groupJoinedByCircle(input({ linked: [LINKED[0]] })), []);
  assert.deepEqual(groupJoinedByCircle(input({ linked: [] })), []);
});

test("order is home then link order with others last, and zero counts are left out", () => {
  const groups = groupJoinedByCircle(input({
    joins: [{ id: "u1", reply: "coming" }, { id: "u2", reply: "coming" }, { id: "u3", reply: "coming" }],
    memberOf: members({ host: ["c"], u1: ["c"], u2: [], u3: ["b"] }),
  }));
  assert.deepEqual(groups, [
    { id: "b", name: "Climbing", count: 1 },
    { id: "c", name: "Wine lovers", count: 2 },
    { id: null, name: "others", count: 1 },
  ]);
});
