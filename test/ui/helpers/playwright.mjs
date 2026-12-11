// Playwright helpers for app UI tests. This file is NOT synced by scripts/sync.sh:
// copy it into your app's test folder. It takes a Playwright `page` and imports
// nothing (no @playwright/test, no playwright-core).
//
//   swipeTouch(page, locator, { dx, dy, steps })  Chrome only (CDP touch events)
//   pasteImage(page, selector, pngBase64)         fires a paste with a PNG file; returns defaultPrevented
//   pasteText(page, selector, text)               fires a paste with text/plain; returns defaultPrevented
//   contrast(hexA, hexB), parseCss(css)           WCAG contrast math

// ---------- contrast ----------

export function hex(value) {
  return [1, 3, 5].map(function (at) { return parseInt(value.slice(at, at + 2), 16); });
}

function channel(value) {
  var c = value / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function luminance(rgb) {
  return 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
}

// Each side is '#rrggbb' or an [r, g, b] array.
export function contrast(a, b) {
  var x = luminance(typeof a === 'string' ? hex(a) : a);
  var y = luminance(typeof b === 'string' ? hex(b) : b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

// A computed colour from Chrome: rgb(), rgba() or color(srgb ...).
export function parseCss(css) {
  var rgb = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)/.exec(css);
  var srgb = /color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+%?))?\s*\)/.exec(css);
  var m = rgb || srgb;
  if (!m) {
    throw new Error('unreadable colour ' + css);
  }
  var scale = rgb ? 1 : 255;
  var alpha = m[4] === undefined ? 1 : (m[4].slice(-1) === '%' ? parseFloat(m[4]) / 100 : parseFloat(m[4]));
  return { rgb: [Number(m[1]) * scale, Number(m[2]) * scale, Number(m[3]) * scale], alpha: alpha };
}

// ---------- touch ----------

// The CDP touch events for a drag that starts at (x, y): start, `steps` moves, end.
export function touchPlan(x, y, dx, dy, steps) {
  var n = steps > 0 ? steps : 8;
  var plan = [{ type: 'touchStart', touchPoints: [{ x: x, y: y }] }];
  for (var i = 1; i <= n; i++) {
    plan.push({
      type: 'touchMove',
      touchPoints: [{ x: Math.round(x + (dx * i) / n), y: Math.round(y + (dy * i) / n) }]
    });
  }
  plan.push({ type: 'touchEnd', touchPoints: [] });
  return plan;
}

// Drags a finger from the middle of the locator by (dx, dy). Chrome only: it
// uses a CDP session. The context needs hasTouch: true. Defaults: dx -90, dy 1, 9 steps.
export async function swipeTouch(page, locator, options) {
  var o = options || {};
  var box = await locator.boundingBox();
  if (!box) {
    throw new Error('swipeTouch: the element has no box');
  }
  var x = Math.round(box.x + box.width / 2);
  var y = Math.round(box.y + box.height / 2);
  var plan = touchPlan(x, y, o.dx === undefined ? -90 : o.dx, o.dy === undefined ? 1 : o.dy, o.steps || 9);
  var cdp = await page.context().newCDPSession(page);
  try {
    for (var i = 0; i < plan.length; i++) {
      await cdp.send('Input.dispatchTouchEvent', plan[i]);
      if (plan[i].type === 'touchMove') {
        await page.waitForTimeout(16);
      }
    }
  } finally {
    await cdp.detach();
  }
}

// ---------- paste ----------

// The function source that runs in the page. Built as text so a test can check it.
export function pasteScript() {
  return '(function (args) {' +
    ' var data = new DataTransfer();' +
    ' if (args.kind === "image") {' +
    '   var bytes = Uint8Array.from(atob(args.value), function (c) { return c.charCodeAt(0); });' +
    '   data.items.add(new File([bytes], "paste.png", { type: "image/png" }));' +
    ' } else {' +
    '   data.setData("text/plain", args.value);' +
    ' }' +
    ' var event = new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true });' +
    ' document.querySelector(args.selector).dispatchEvent(event);' +
    ' return event.defaultPrevented;' +
    '})';
}

function paste(page, kind, selector, value) {
  return page.evaluate(pasteScript() + '(' + JSON.stringify({ kind: kind, selector: selector, value: value }) + ')');
}

// Works in Chromium, Firefox and WebKit. Returns event.defaultPrevented.
export function pasteImage(page, selector, pngBase64) {
  return paste(page, 'image', selector, pngBase64);
}

export function pasteText(page, selector, text) {
  return paste(page, 'text', selector, text);
}
