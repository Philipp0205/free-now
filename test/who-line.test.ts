import assert from "node:assert/strict";
import test from "node:test";
import { whoLine } from "../public/js/plans/who-line.js";

const p = (id: string, name: string, reply = "in") => ({ id, name, reply });
const ME = "me";
const me = (reply = "in") => p(ME, "Me", reply);

test("one person", () => {
  assert.equal(whoLine([p("k", "Kruno")], ME), "Kruno is in");
  assert.equal(whoLine([me()], ME), "You're in");
});

test("You come first, then the others in order", () => {
  assert.equal(whoLine([p("k", "Kruno"), me(), p("a", "Amanda")], ME), "You, Kruno and Amanda are in");
});

test("two names use and, many names use and before the last without an Oxford comma", () => {
  assert.equal(whoLine([p("k", "Kruno"), p("a", "Amanda")], ME), "Kruno and Amanda are in");
  const crew = [me(), p("k", "Kruno"), p("a", "Amanda"), p("m", "Marius"), p("j", "Jonas K"), p("c", "Christine"), p("i", "Miri")];
  assert.equal(whoLine(crew, ME), "You, Kruno, Amanda, Marius, Jonas K, Christine and Miri are in");
});

test("maybes are a short group after a dot", () => {
  const crew = [p("k", "Kruno"), p("v", "Vicky", "maybe")];
  assert.equal(whoLine(crew, ME), "Kruno is in · Vicky maybe");
  assert.equal(whoLine([p("k", "Kruno"), p("v", "Vicky", "maybe"), p("j", "Jonas", "maybe")], ME), "Kruno is in · Vicky and Jonas maybe");
  assert.equal(whoLine([p("k", "Kruno"), me("maybe")], ME), "Kruno is in · You maybe");
});

test("only maybes keep the verb", () => {
  assert.equal(whoLine([p("v", "Vicky", "maybe")], ME), "Vicky is maybe");
  assert.equal(whoLine([p("v", "Vicky", "maybe"), p("j", "Jonas", "maybe")], ME), "Vicky and Jonas are maybe");
  assert.equal(whoLine([me("maybe")], ME), "You're maybe");
});

test("nobody gives an empty string", () => {
  assert.equal(whoLine([], ME), "");
  assert.equal(whoLine(undefined as never, ME), "");
});

test("more than 6 names show six and then and N more", () => {
  const crew = [me(), ...["A", "B", "C", "D", "E", "F", "G", "H"].map((n) => p(n, n))];
  assert.equal(whoLine(crew, ME), "You, A, B, C, D, E and 3 more are in");
  assert.equal(whoLine(crew.slice(0, 8), ME), "You, A, B, C, D, E and 2 more are in");
  assert.equal(whoLine(crew.slice(0, 7), ME), "You, A, B, C, D, E and F are in", "seven still list everyone, never and 1 more");
});

test("a viewer who is maybe leads the maybe group and is not in the in-group", () => {
  assert.equal(whoLine([p("k", "Kruno"), p("v", "Vicky", "maybe"), me("maybe")], ME), "Kruno is in · You and Vicky maybe");
});

test("a declined person is not listed", () => {
  assert.equal(whoLine([p("k", "Kruno"), p("b", "Bea", "declined")], ME), "Kruno is in");
  assert.equal(whoLine([p("b", "Bea", "declined")], ME), "");
});
