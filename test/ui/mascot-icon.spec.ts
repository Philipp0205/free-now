import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import { useHangry } from "./harness.js";

/** Screenshots land in test/ui/screenshots/mascot-icon/ (git-ignored). */
const SHOT_DIR = path.resolve("test/ui/screenshots/mascot-icon");
const hangry = useHangry();

test("the manifest and apple-touch icons are served as PNGs at their declared size", async () => {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  const manifest = (await (await fetch(`${hangry.baseUrl}/manifest.webmanifest`)).json()) as {
    icons: Array<{ src: string; sizes: string }>;
  };
  const icons = [...manifest.icons.map((i) => ({ src: i.src, side: Number(i.sizes.split("x")[0]) })), { src: "/icons/icon-180.png", side: 180 }];
  assert.ok(icons.length >= 5);

  const context = await hangry.browser.newContext({ viewport: { width: 600, height: 600 } });
  const page = await context.newPage();
  for (const { src, side } of icons) {
    const res = await fetch(`${hangry.baseUrl}${src}`);
    assert.equal(res.status, 200, src);
    assert.match(res.headers.get("content-type") ?? "", /image\/png/, src);
    await page.goto(`${hangry.baseUrl}${src}`);
    const size = await page.evaluate(() => {
      const img = document.querySelector("img")!;
      return { width: img.naturalWidth, height: img.naturalHeight };
    });
    assert.deepEqual(size, { width: side, height: side }, src);
    await page.screenshot({ path: path.join(SHOT_DIR, `${path.basename(src, ".png")}-${side}.png`) });
  }
  await context.close();
});
