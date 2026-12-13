import assert from "node:assert/strict";
import test from "node:test";
import { topicCreateRecipients, topicReplyRecipients } from "../src/chat/topic-notify.js";

const members = ["ada", "ben", "cy", "dee", "eli"];

test("a new topic goes to every member except the starter", () => {
  assert.deepEqual(topicCreateRecipients({ memberIds: members, starterId: "ada", mutedIds: [] }), ["ben", "cy", "dee", "eli"]);
});

test("a new topic skips members who muted the circle", () => {
  assert.deepEqual(topicCreateRecipients({ memberIds: members, starterId: "ada", mutedIds: ["cy", "eli"] }), ["ben", "dee"]);
});

const reply = (over: Partial<Parameters<typeof topicReplyRecipients>[0]> = {}) =>
  topicReplyRecipients({
    memberIds: members,
    starterId: "ada",
    repliers: ["ada", "ben"],
    people: [{ userId: "ada", following: true }, { userId: "ben", following: true }],
    senderId: "ben",
    mutedIds: [],
    ...over,
  });

test("a reply goes to the starter and earlier repliers, not the sender", () => {
  assert.deepEqual(reply(), ["ada"]);
  assert.deepEqual(reply({ senderId: "ada" }), ["ben"]);
});

test("non-participants get nothing, followers do", () => {
  assert.ok(!reply().includes("cy"));
  const people = [{ userId: "ada", following: true }, { userId: "ben", following: true }, { userId: "cy", following: true }];
  assert.deepEqual(reply({ people }), ["ada", "cy"]);
});

test("someone who left is skipped, even if they replied before", () => {
  const people = [{ userId: "ada", following: false }, { userId: "ben", following: true }];
  assert.deepEqual(reply({ people, senderId: "cy" }), ["ben"]);
});

test("a member who muted the circle gets no reply push", () => {
  assert.deepEqual(reply({ mutedIds: ["ada"] }), []);
});

test("someone no longer in the circle is skipped", () => {
  assert.deepEqual(reply({ memberIds: ["ben", "cy"], senderId: "cy" }), ["ben"]);
});
