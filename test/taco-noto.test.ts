import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

test("THIRD_PARTY.md credits the Noto Emoji taco under Apache 2.0", () => {
  const text = fs.readFileSync("THIRD_PARTY.md", "utf8");
  assert.match(text, /Noto/);
  assert.match(text, /Apache License 2\.0/);
  assert.ok(text.includes("https://www.apache.org/licenses/LICENSE-2.0"));
  assert.ok(!text.includes("\u2014"));
});

test("the source Noto taco svg is kept in the repo", () => {
  assert.ok(fs.existsSync("third_party/noto-emoji/emoji_u1f32e.svg"));
});

test("the taco shell module stays small and keeps its hooks", () => {
  const file = "public/js/home/taco-shell.js";
  assert.ok(fs.statSync(file).size < 9000);
  // The shell keeps the face hooks; the form art module keeps the shell layer and arm hooks.
  const src = fs.readFileSync(file, "utf8") + fs.readFileSync("public/js/home/taco-form-art.js", "utf8");
  for (const hook of ["t-back", "t-front", "t-arm", "t-face", "t-eyes-closed", "t-eyes-open", "t-cheeks"]) {
    assert.ok(src.includes(`class="${hook}"`), hook);
  }
});
