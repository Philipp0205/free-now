import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { TACO_FALLBACK_MS, TACO_MS, tacoKind, tacoParticles } from "../public/js/plans/rsvp-taco-plan.js";
import { miniTaco, sadTaco, sparkle, teardrop } from "../public/js/home/taco-mini.js";

test("only turning in or can't on plays a reaction, and each has its own kind", () => {
  assert.equal(tacoKind("in"), "happy");
  assert.equal(tacoKind("declined"), "sad");
  for (const other of ["maybe", "join", "", undefined, null]) assert.equal(tacoKind(other), null);
  assert.deepEqual(tacoParticles(tacoKind("maybe")), []);
});

test("the happy burst is 5 tacos of 18 to 26px and a few sparkles", () => {
  const parts = tacoParticles("happy");
  const tacos = parts.filter((part) => part.type === "taco");
  assert.equal(tacos.length, 5);
  for (const taco of tacos) assert.ok(taco.size >= 18 && taco.size <= 26, `size ${taco.size}`);
  assert.ok(parts.filter((part) => part.type === "spark").length >= 3);
  assert.equal(parts.length, tacos.length + parts.filter((part) => part.type === "spark").length);
});

test("the sad reaction is one drooping taco and one tear that falls", () => {
  const parts = tacoParticles("sad");
  assert.deepEqual(parts.map((part) => part.type), ["sad", "tear"]);
  assert.ok(parts[1].dy > 0, "the tear falls");
  assert.ok(parts[0].dy > 0 && parts[0].rot > 0, "the taco droops and tilts");
});

test("every particle carries the offsets the css reads, and every delay fits inside the 900ms run", () => {
  for (const kind of ["happy", "sad"]) {
    for (const part of tacoParticles(kind)) {
      for (const key of ["dx", "dy", "rot", "size", "delay"] as const) assert.equal(typeof part[key], "number", `${kind} ${key}`);
      assert.ok(part.delay <= 100 || part.type === "tear");
    }
  }
  assert.equal(TACO_MS, 900);
  assert.ok(TACO_FALLBACK_MS >= 1200);
});

test("the mini art is small, aria-hidden svg in the Noto colours", () => {
  for (const art of [miniTaco(), sadTaco(), sparkle(), teardrop()]) {
    assert.match(art, /^<svg viewBox="[^"]+" aria-hidden="true"/);
    assert.ok(art.length < 5000, `${art.length} bytes`);
  }
  assert.ok(miniTaco().includes("#FFAA00"));
  assert.ok((miniTaco().match(/<path/g) ?? []).length <= 6, "a handful of paths");
  assert.ok(sparkle().includes("#fff6b0"));
  assert.ok(teardrop().includes("#6cc7f0"));
  assert.ok(sadTaco().includes("stroke"), "the sad face is drawn");
});

test("the overlay module has no em dashes and the shell stays under 9000 bytes", () => {
  for (const file of ["public/js/plans/rsvp-taco.js", "public/js/plans/rsvp-taco-plan.js", "public/js/home/taco-mini.js"]) {
    assert.ok(!fs.readFileSync(file, "utf8").includes("\u2014"), file);
  }
  assert.ok(fs.statSync("public/js/home/taco-shell.js").size < 9000);
});
