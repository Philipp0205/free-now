import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { BUBBLE_COPY } from "../public/js/home/taco-bubble-copy.js";
import { tacoLevel } from "../public/js/home/taco-joy.js";
import { petMood, tummyOf } from "../public/js/home/taco-pet.js";
import { api, testEmail, withApp } from "./http.js";

test("the tummy meter shows the circle taco level, independently of its fullness", async () => {
  await withApp(async ({ port }) => {
    const user = await api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name: "Taco" } });
    await api(port, "POST", "/api/circles", { token: user.token, body: { name: "Friends" } });
    const me = await api(port, "GET", "/api/me", { token: user.token });
    const state = { me };
    const source = fs.readFileSync("public/js/home/taco-pet-ui.js", "utf8")
      .replace(/^import .*;\n/gm, "").replaceAll("export function ", "function ");
    const render = vm.runInNewContext(`${source}\ntummyMeter`, {
      state, BUBBLE_COPY, tacoLevel, tummyOf, petMood,
      el: (tag: string, attrs: Record<string, string>, children: unknown[] = []) => ({ tag, attrs, children }),
    });
    for (const [level, expected] of [[0, "Lvl 0"], [3, "Lvl 3"], [6, "Lvl 6"], [99, "Lvl 6"]] as const) {
      state.me.circle.heat = { ...me.circle.heat, tummy: 42, level };
      const group = render();
      assert.equal(group.children[0].attrs["aria-valuenow"], "42");
      assert.equal(group.children[1].attrs.text, expected);
    }
    state.me.circle.heat = null;
    assert.equal(render(), null);
  });
});
