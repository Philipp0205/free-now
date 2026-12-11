import assert from "node:assert/strict";
import test from "node:test";
import { tacoFrame } from "../public/js/taco/taco-frame.js";

const has = (svg: string, name: string) => new RegExp(`class="[^"]*taco-frame-${name}[ "]`).test(svg);
const total = (svg: string, name: string) => (svg.match(new RegExp(`class="[^"]*taco-frame-${name}[ "]`, "g")) ?? []).length;
const circles = (svg: string) => (svg.match(/<circle/g) ?? []).length;

test("level 0 has no ring marks, level 1 is one dotted lime stroke, level 2 two concentric strokes", () => {
  assert.equal(circles(tacoFrame(0, 40)), 0);
  const mild = tacoFrame(1, 40);
  assert.equal(circles(mild), 1);
  assert.ok(mild.includes("#a6e22e") && mild.includes("stroke-dasharray") && mild.includes('stroke-linecap="round"'));
  const medium = tacoFrame(2, 40);
  assert.equal(total(medium, "ring"), 2);
  const radii = [...medium.matchAll(/class="taco-frame-ring" cx="50" cy="50" r="([\d.]+)"/g)].map((m) => Number(m[1]));
  assert.equal(new Set(radii).size, 2, "two different radii");
  assert.ok(medium.includes("#ffc83d") && has(medium, "hi"));
});

test("each level has its own marks: glow at 3, pulse and sheen at 4, flame and tips at 5, sparkles at 6", () => {
  assert.ok(has(tacoFrame(3, 72), "glow") && !has(tacoFrame(3, 72), "pulse") && tacoFrame(3, 72).includes("#ff7a1a"));
  const hot = tacoFrame(4, 72);
  assert.ok(has(hot, "pulse") && has(hot, "sheen") && !has(hot, "flame") && hot.includes("#ff1f3d"));
  const fuego = tacoFrame(5, 72);
  assert.ok(has(fuego, "flame") && has(fuego, "sheen") && total(fuego, "flicker") >= 8 && !has(fuego, "spark"));
  const volcan = tacoFrame(6, 72);
  assert.ok(has(volcan, "pulse") && has(volcan, "orbit") && total(volcan, "spark") >= 3 && volcan.includes("#ffd23f"));
  for (const level of [0, 1, 2, 3]) for (const part of ["pulse", "sheen", "flame", "flicker", "orbit", "spark"]) assert.ok(!has(tacoFrame(level, 72), part), `level ${level} is static: no ${part}`);
  for (const level of [1, 2, 3, 4]) assert.ok(!has(tacoFrame(level, 72), "spark") && !has(tacoFrame(level, 72), "flicker"));
});

test("small has thinner strokes and fewer tips and sparkles than large, and the variant follows the size", () => {
  assert.ok(tacoFrame(6, 47).includes('data-frame="small"'));
  assert.ok(tacoFrame(6, 48).includes('data-frame="large"'));
  assert.ok(total(tacoFrame(5, 28), "flicker") <= 4 && total(tacoFrame(5, 28), "flicker") >= 1);
  assert.ok(total(tacoFrame(5, 28), "flicker") < total(tacoFrame(5, 72), "flicker"));
  assert.ok(total(tacoFrame(6, 28), "spark") === 2 && total(tacoFrame(6, 72), "spark") > 2);
  for (let level = 1; level <= 6; level += 1) assert.notEqual(tacoFrame(level, 28), tacoFrame(level, 72));
});

test("every level draws a different ring", () => {
  const all = [0, 1, 2, 3, 4, 5, 6].map((level) => tacoFrame(level, 40).replace(/data-level="\d"/, ""));
  assert.equal(new Set(all).size, 7);
});

test("the frame is an aria-hidden overlay and odd levels clamp", () => {
  const svg = tacoFrame(2, 40);
  assert.ok(svg.includes('viewBox="0 0 100 100"') && svg.includes('aria-hidden="true"'));
  assert.ok(tacoFrame(99, 40).includes('data-level="6"'));
  assert.ok(tacoFrame(NaN, 40).includes('data-level="0"'));
});
