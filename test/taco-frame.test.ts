import assert from "node:assert/strict";
import test from "node:test";
import { tacoFrame } from "../public/js/taco/taco-frame.js";

const count = (svg: string, name: string) => (svg.match(new RegExp(`<g class="taco-frame-${name}">(.*?)</g>`, "s"))?.[1].match(/<(circle|ellipse|rect|path)/g) ?? []).length;
const has = (svg: string, name: string) => svg.includes(`class="taco-frame-${name}"`);
const ORDER = ["toast", "lettuce", "tomato", "cheese", "salsa", "jalapeno"];

test("each level keeps the toppings below it and adds its own", () => {
  for (let level = 0; level <= 6; level += 1) {
    const svg = tacoFrame(level, 28);
    ORDER.forEach((name, index) => assert.equal(has(svg, name), index <= level, `${name} at level ${level}`));
    assert.equal(has(svg, "lime"), level >= 5);
    assert.ok(svg.includes(`data-level="${level}"`));
  }
});

test("small has fewer marks than large, and the variant follows the size", () => {
  assert.ok(tacoFrame(6, 47).includes('data-frame="small"'));
  assert.ok(tacoFrame(6, 48).includes('data-frame="large"'));
  for (const name of [...ORDER, "lime"]) {
    const small = count(tacoFrame(6, 28), name);
    assert.ok(small >= 1 && small <= 4, `${name} small has ${small} mark elements`);
    assert.ok(count(tacoFrame(6, 72), name) >= small, `${name} large has at least as many`);
  }
  assert.ok(count(tacoFrame(6, 72), "toast") > count(tacoFrame(6, 28), "toast"));
});

test("curl starts at level 5, gold and steam only at level 6", () => {
  for (let level = 0; level <= 6; level += 1) {
    const svg = tacoFrame(level, 40);
    assert.equal(has(svg, "curl"), level >= 5);
    assert.equal(has(svg, "gold"), level === 6);
    assert.equal(has(svg, "steam"), level === 6);
  }
  assert.notEqual(tacoFrame(5, 40), tacoFrame(6, 40));
});

test("the frame is an aria-hidden overlay and odd levels clamp", () => {
  const svg = tacoFrame(2, 40);
  assert.ok(svg.includes('viewBox="0 0 100 100"') && svg.includes('aria-hidden="true"'));
  assert.ok(tacoFrame(99, 40).includes('data-level="6"'));
  assert.ok(tacoFrame(NaN, 40).includes('data-level="0"'));
});
