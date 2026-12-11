import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// The kit script is a classic script: run it against a stub window and use AppKit.clipboardImage.
const win: any = {};
vm.runInNewContext(readFileSync("public/app-kit/ak-clipboard.js", "utf8"), { window: win });
const { clipboardImage } = win.AppKit;

const png = { type: "image/png", name: "a.png" };
const txt = { type: "text/plain", name: "a.txt" };

test("clipboardImage prefers an image in files", () => {
  assert.equal(clipboardImage({ files: [txt, png], items: [] }), png);
});

test("clipboardImage falls back to file items and skips string items", () => {
  const items = [
    { kind: "string", type: "image/png", getAsFile: () => txt },
    { kind: "file", type: "image/jpeg", getAsFile: () => png },
  ];
  assert.equal(clipboardImage({ files: [], items }), png);
});

test("clipboardImage is null for text only or missing data", () => {
  assert.equal(clipboardImage({ files: [txt], items: [{ kind: "string", type: "text/plain" }] }), null);
  assert.equal(clipboardImage(null), null);
});
