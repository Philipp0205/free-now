import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

test("map card rebuilds and attribution changes place the menu after the card finds its position", async () => {
  let openPin = () => { assert.fail("pin click was not bound"); };
  let attributionTop = 470;
  let attributionResize = () => {};
  let card = 0;
  const placements: Array<{ card: number; bottom: string }> = [];
  const properties = new Map<string, string>();
  const attribution = { dataset: {}, getBoundingClientRect: () => ({ top: attributionTop }) };
  const mapHost = {
    isConnected: true,
    querySelector: () => attribution,
    getBoundingClientRect: () => ({ bottom: 500 }),
  };
  const cardHost = { replaceChildren: (next: number) => { card = next; } };
  const map = {
    getContainer: () => mapHost,
    getCenter: () => ({ lat: 52.5, lng: 13.4 }),
    whenReady: (ready: () => void) => ready(),
    fitBounds: () => {},
    invalidateSize: () => {},
    on: () => {},
    remove: () => {},
  };
  const marker = {
    on: (_: string, handler: () => void) => { openPin = handler; },
    off: () => {},
    addTo: () => {},
  };
  const L = {
    map: () => map,
    control: { zoom: () => ({ addTo: () => {} }) },
    tileLayer: () => ({ addTo: () => {} }),
    divIcon: () => ({}),
    marker: () => marker,
  };
  class ResizeObserver {
    constructor(callback: () => void) { attributionResize = callback; }
    observe() {}
  }
  const bindMap = vm.runInNewContext(
    `${fs.readFileSync("public/js/map.js", "utf8").replace("export function bindMap", "function bindMap")}\nbindMap;`,
    {
      window: { L, ResizeObserver },
      ResizeObserver,
      document: {
        getElementById: (id: string) => id === "hangry-map" ? mapHost : cardHost,
        querySelector: () => ({ style: { setProperty: (key: string, value: string) => properties.set(key, value) } }),
        createElement: () => ({ style: { setProperty() {} }, append() {} }),
      },
      setTimeout,
      clearTimeout,
    },
  );
  const app = bindMap({
    state: { tab: "map" },
    collectPins: () => [{ kind: "plan", id: "lunch", lat: 52.5, lng: 13.4 }],
    mapCard: () => card + 1,
    placeCardMenu: () => {
      if (card) placements.push({ card, bottom: properties.get("--attr-h")! });
    },
  });
  try {
    await app.mountMap();
    openPin();
    assert.deepEqual(placements.at(-1), { card: 1, bottom: "38px" });
    placements.length = 0;
    await app.mountMap();
    assert.deepEqual(placements.at(-1), { card: 2, bottom: "38px" }, "the async rebuild places its new menu");
    placements.length = 0;
    attributionTop = 450;
    attributionResize();
    assert.deepEqual(placements.at(-1), { card: 2, bottom: "58px" }, "wrapped attribution moves the card and its menu together");
  } finally {
    app.destroyLiveMap();
  }
});
