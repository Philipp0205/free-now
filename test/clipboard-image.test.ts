import assert from "node:assert/strict";
import test from "node:test";
// @ts-expect-error plain browser module without types
import { clipboardImage } from "../public/js/chat/clipboard-image.js";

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
