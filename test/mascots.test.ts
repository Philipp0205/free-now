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
    assert.equal(svg.includes("t-joy\""), level > 0, "an animal has its own face at stage 0 and the stage face from stage 1 up");
    assert.ok(!svg.includes("sleepy"));
    assert.ok(svg.includes(`data-level="${level}"`));
  }
  assert.ok(stillTaco(6, 56, "fox").includes("t-heat-flame"));
  assert.ok(stillTaco(2, 56).includes("t-joy"), "the taco keeps its face");
  assert.ok(!stillTaco(0, 56).includes("t-oface"), "the taco has no object face");
});

test("every object mascot has a calm sleepy face at stage 0, animals and the taco do not, stage 1+ is unchanged", () => {
  for (const m of MASCOTS) {
    const calm = m.category !== "friends";
    const zero = stillTaco(0, 56, m.id);
    assert.equal(zero.includes('data-expression="sleepy"'), calm, `${m.id} stage 0`);
    if (m.id === "taco") assert.ok(!zero.includes("t-oface"));
    for (let level = 1; level <= 6; level++) {
      const svg = stillTaco(level, 56, m.id);
      assert.ok(!svg.includes("sleepy"), `${m.id} stage ${level}`);
      if (m.id !== "taco") assert.equal((svg.match(/t-joy"/g) ?? []).length, 1, `${m.id} stage ${level}`);
    }
  }
});

test("an object's face is drawn straight on it with no patch, an animal keeps its patch, books and coffee use a light ink", () => {
  for (const m of MASCOTS) {
    for (const level of [0, 3]) {
      const svg = stillTaco(level, 56, m.id);
      if (m.category === "friends" && m.id !== "taco" && level > 0) assert.ok(svg.includes("<ellipse rx=\"22\""), `${m.id} keeps its patch`);
      if (m.category !== "friends") assert.ok(!svg.includes("<ellipse rx=\"22\""), `${m.id} stage ${level} has no patch`);
    }
  }
  for (const id of ["books", "coffee", "wine"]) {
    const face = stillTaco(0, 56, id).split("t-oface")[1];
    assert.ok(face.includes("#fff1dc") && !face.includes("#4a2208"), `${id} uses a light ink`);
  }
  assert.ok(stillTaco(0, 56, "pizza").includes("#4a2208"), "pizza keeps the taco ink");
});

test("the built worker precaches the mascot svgs", () => {
  const cfg = fs.readFileSync("vite.config.ts", "utf8");
  assert.ok(cfg.includes('"mascots"') && cfg.includes("mascots/*.svg"));
});
