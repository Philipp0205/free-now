import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { CATEGORIES, DEFAULT_MASCOT, MASCOTS, isDrawn, mascotById, mascotOfCircle, mascotsIn, objectArt } from "../public/js/home/mascots.js";
import { stillTaco } from "../public/js/home/taco-gear-still.js";
import { MASCOT_IDS } from "../src/social/mascots.js";

test("the registry has the 20 mascots in 4 groups, the taco first", () => {
  assert.equal(MASCOTS.length, 20);
  assert.equal(DEFAULT_MASCOT, "taco");
  assert.equal(MASCOTS[0].id, "taco");
  assert.deepEqual(CATEGORIES.map((c) => mascotsIn(c).length), [8, 4, 5, 3]);
  assert.equal(new Set(MASCOTS.map((m) => m.id)).size, 20);
});

test("the client registry and the server list allow the same ids", () => {
  assert.deepEqual(MASCOTS.map((m) => m.id), [...MASCOT_IDS]);
});

test("every mascot has a label and an svg in public/mascots, kept with the Noto license", () => {
  for (const m of MASCOTS) {
    assert.ok(m.label);
    assert.ok(fs.existsSync(`public${m.art}`), m.art);
  }
  assert.ok(fs.existsSync("third_party/noto-emoji/LICENSE-svg"));
});

test("a circle without a mascot, or with an unknown one, gets the taco", () => {
  assert.equal(mascotOfCircle({}).id, "taco");
  assert.equal(mascotOfCircle(null).id, "taco");
  assert.equal(mascotOfCircle({ mascot: "nope" }).id, "taco");
  assert.equal(mascotOfCircle({ mascot: "cat" }).id, "cat");
  assert.ok(isDrawn(mascotById("taco")));
  assert.ok(!isDrawn(mascotById("cat")));
});

test("a still mascot shows its object with the same stage effects at every level", () => {
  for (let level = 0; level <= 6; level++) {
    const svg = stillTaco(level, 56, "fox");
    assert.ok(svg.includes(objectArt(mascotById("fox"))));
    assert.equal(svg.includes("t-joy\""), level > 0, "the stage face shows from stage 1 up");
    assert.ok(svg.includes(`data-level="${level}"`));
  }
  assert.ok(stillTaco(6, 56, "fox").includes("t-heat-flame"));
  assert.ok(stillTaco(2, 56).includes("t-joy"), "the taco keeps its face");
});

test("the built worker precaches the mascot svgs", () => {
  const cfg = fs.readFileSync("vite.config.ts", "utf8");
  assert.ok(cfg.includes('"mascots"') && cfg.includes("mascots/*.svg"));
});
