import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { THEME_COPY } from "../public/js/app-meta/theme-copy.js";

const KIT = fs.readFileSync("public/app-kit/ak-theme.js", "utf8");
const ATTR = "data-ak-scheme";

function fakeStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => (data.has(key) ? data.get(key)! : null),
    setItem: (key: string, value: string) => { data.set(key, String(value)); },
  };
}

/** The kit's theme over a fake storage, root element and themeColor, configured the way index.html does it. */
function kit(storage: unknown = fakeStorage(), withThemeColor = true) {
  const attrs = new Map<string, string>();
  const colorCalls: unknown[][] = [];
  const win: any = { localStorage: storage };
  if (withThemeColor) win.AppKit = { themeColor: { start: (...args: unknown[]) => { colorCalls.push(args); } } };
  const document = { documentElement: { setAttribute: (name: string, value: string) => { attrs.set(name, value); }, removeAttribute: (name: string) => { attrs.delete(name); } } };
  vm.runInNewContext(KIT, { window: win, document });
  win.AppKit.theme.configure({ storageKey: "fn_theme" });
  return { theme: win.AppKit.theme, attrs, colorCalls };
}

test("the key is the one saved choices already use, and the kit sets the attribute the stylesheet reads", () => {
  const store = fakeStorage();
  const { theme, attrs } = kit(store);
  theme.set("dark");
  assert.equal(store.data.get("fn_theme"), "dark");
  assert.equal(attrs.get(ATTR), "dark");
  assert.equal(store.data.has("ak-theme"), false, "no second key");
});

test("a choice saved before the move still applies", () => {
  for (const saved of ["dark", "light"]) {
    const { theme, attrs } = kit(fakeStorage({ fn_theme: saved }));
    assert.equal(theme.get(), saved);
    theme.apply();
    assert.equal(attrs.get(ATTR), saved);
  }
});

test("missing or invalid storage is System", () => {
  assert.equal(kit(fakeStorage()).theme.get(), "system");
  assert.equal(kit(null).theme.get(), "system");
  for (const bad of ["", "DARK", "auto", "1", " light", "null", "undefined"]) {
    assert.equal(kit(fakeStorage({ fn_theme: bad })).theme.get(), "system", `"${bad}"`);
  }
  const broken = { getItem: () => { throw new Error("denied"); } };
  assert.equal(kit(broken).theme.get(), "system");
});

test("a choice is saved and read back, and a bad one is saved as System", () => {
  const store = fakeStorage();
  const { theme } = kit(store);
  for (const choice of ["dark", "light", "system"]) {
    theme.set(choice);
    assert.equal(store.data.get("fn_theme"), choice);
    assert.equal(theme.get(), choice);
  }
  theme.set("neon");
  assert.equal(store.data.get("fn_theme"), "system");
  assert.doesNotThrow(() => kit({ getItem: () => null, setItem: () => { throw new Error("full"); } }).theme.set("dark"));
});

test("System forces nothing, Dark and Light force their own scheme, and System after a forced value clears it", () => {
  const { theme, attrs } = kit();
  theme.apply();
  assert.equal(attrs.has(ATTR), false);
  for (const forced of ["dark", "light"]) {
    theme.set(forced);
    assert.equal(attrs.get(ATTR), forced);
    theme.set("system");
    assert.equal(attrs.has(ATTR), false, `after ${forced}`);
  }
});

test("a change asks the kit to read the browser bar colour again, and works without it", () => {
  const { theme, colorCalls } = kit();
  theme.set("light");
  theme.set("system");
  assert.equal(colorCalls.length, 2);
  assert.doesNotThrow(() => kit(fakeStorage(), false).theme.set("dark"));
});

test("index.html applies the saved theme in the head, before the stylesheets, so the first paint is right", () => {
  const html = fs.readFileSync("public/index.html", "utf8");
  const script = html.indexOf('src="/app-kit/ak-theme.js"');
  const apply = html.indexOf("AppKit.theme.apply()");
  assert.ok(script > 0 && apply > script, "the kit script comes first, then apply()");
  assert.ok(html.indexOf('storageKey: "fn_theme"') > script && html.indexOf('storageKey: "fn_theme"') < apply);
  assert.ok(apply < html.indexOf('rel="stylesheet"'), "before the first stylesheet");
});

test("the words for the three choices", () => {
  assert.deepEqual(THEME_COPY.options, { system: "System", dark: "Dark", light: "Light" });
  for (const text of [THEME_COPY.section, THEME_COPY.heading, THEME_COPY.help, ...Object.values(THEME_COPY.options)]) {
    assert.ok(!text.includes("\u2014"), text);
  }
});
