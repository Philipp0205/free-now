import assert from "node:assert/strict";
import test from "node:test";
import { JOY, effectCount, stageFor } from "../public/js/home/taco-joy.js";
import { flames, joyFace, joyVars, particles } from "../public/js/home/taco-joy-art.js";

const count = (svg: string, name: string) => (svg.match(new RegExp(`class="${name}"`, "g")) ?? []).length;
const numbers = ["sat", "glow", "bounce", "hue"] as const;

test("the stage table has seven levels and every look number grows level by level", () => {
  assert.equal(JOY.length, 7);
  for (let level = 1; level < JOY.length; level++) {
    const [a, b] = [JOY[level - 1], JOY[level]];
    assert.ok(b.glow > a.glow, `glow at ${level}`);
    assert.ok(b.bounce > a.bounce, `bounce at ${level}`);
    assert.ok(b.period < a.period, `speed at ${level}`);
    assert.ok(b.sat > a.sat, `saturation at ${level}`);
    assert.ok(b.hue < a.hue, `warmth at ${level}`);
    assert.ok(effectCount(b) > effectCount(a), `effects at ${level}`);
    for (const kind of ["sparkles", "hearts", "confetti", "flames"] as const) assert.ok(b[kind] >= a[kind], `${kind} never drop at ${level}`);
    assert.notEqual(b.expression, a.expression, `expression at ${level}`);
  }
  assert.equal(effectCount(JOY[0]), 0, "no effects at 0");
  assert.ok(numbers.every((key) => typeof JOY[0][key] === "number"));
});

test("flames and the aura only come at the top two stages, hearts from level 3", () => {
  assert.deepEqual(JOY.map((s) => s.flames > 0), [false, false, false, false, false, true, true]);
  assert.deepEqual(JOY.map((s) => s.hearts > 0), [false, false, false, true, true, true, true]);
  assert.equal(stageFor(99), JOY[6]);
  assert.equal(stageFor(-1), JOY[0]);
});

test("the art draws exactly what the table says", () => {
  JOY.forEach((s, level) => {
    assert.equal(count(particles(level), "t-heat-spark"), s.sparkles, `sparkles ${level}`);
    assert.equal(count(particles(level), "t-joy-heart"), s.hearts, `hearts ${level}`);
    assert.equal(count(particles(level), "t-joy-confetti"), s.confetti, `confetti ${level}`);
    assert.equal(count(flames(level), "t-heat-flame"), s.flames, `flames ${level}`);
    assert.ok(joyFace(s.expression).includes(`data-expression="${s.expression}"`));
    assert.ok(!joyFace(s.expression).includes("undefined") && !joyFace(s.expression).includes("\u2014"));
    assert.ok(joyVars(level).includes(`--joy-glow:${s.glow};`));
  });
  assert.equal(flames(3), "");
});

test("every expression has its own face, with ^ ^ eyes and cheeks from stage 4 and star eyes at the top", () => {
  const faces = new Set(JOY.map((s) => joyFace(s.expression)));
  assert.equal(faces.size, 7);
  assert.ok(!joyFace("smile").includes("#ff7d9f"), "no rosy cheeks yet");
  for (const level of [4, 5, 6]) assert.ok(joyFace(JOY[level].expression).includes("#ff7d9f"), `cheeks ${level}`);
  assert.ok(joyFace("glad").includes("M-13-5q4-6 8 0"), "closed happy eyes");
  assert.ok(joyFace("stars").includes("#ffd23f"), "star eyes");
});
