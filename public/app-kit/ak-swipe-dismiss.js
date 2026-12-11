/*
 * AppKit.swipeDismiss: swipe a list row to the left to dismiss it (touch and
 * pen), with a real X button for mouse and keyboard.
 *
 *   var ctl = AppKit.swipeDismiss(row, {
 *     onDismiss: function () { return fetch(...); },  // required, may return a Promise
 *     content: '.ak-swipe-content',  // the part that slides (default: .ak-swipe-content inside the row, else the row)
 *     button: '.ak-swipe-x',         // the row's X button (selector or element)
 *     threshold: 40,                 // px to commit
 *     max: 72,                       // px the row follows the finger
 *     remove: true,                  // remove the row after a successful dismiss
 *     focusFallback: null,           // element or selector focused when no other X is left
 *     onError: function (err) {}     // after the row is restored
 *   });
 *   ctl.dismiss(fromKeyboard);       // the same path as a committed swipe
 *   ctl.destroy();
 *
 * Touch and pen only: a mouse never drags, and a pointerdown on the X is not a
 * swipe. A leftwards move of more than 10px that is more than the vertical move
 * starts the drag. Vertical drift hands the gesture back to the scroll.
 * While dragging the row has --ak-swipe (negative px) and .ak-swipe-active; past
 * the threshold it also has .ak-swipe-ready. A committed swipe adds
 * .ak-swipe-leaving (slide out and fade, 160 ms), then calls onDismiss. With
 * prefers-reduced-motion: reduce there is no slide and onDismiss is called at once.
 *
 * If onDismiss resolves, the row is removed (unless remove: false). If it
 * rejects or throws, the row slides back and onError(err) is called.
 *
 * Focus: when the dismiss starts with the focus on the row's X (a keyboard
 * user), focus moves after removal to the X of the next row, else the previous
 * row, else focusFallback. dismiss(true) or dismiss(false) overrides that guess.
 *
 * The click a finger lift can fire right after a committed swipe is swallowed
 * for 350 ms. The X should be a real <button type="button"> with an aria-label
 * from the app. Needs ak-swipe-dismiss.css. Plain ES5. The only global it adds
 * is window.AppKit.
 */
(function () {
  'use strict';

  var AppKit = window.AppKit = window.AppKit || {};
  if (AppKit.swipeDismiss) {
    return;
  }

  var LEAVE_MS = 160;
  var CLICK_GUARD_MS = 350;
  var ENGAGE_PX = 10;
  var DEFAULT_BUTTON = '.ak-swipe-x';

  function reducedMotion() {
    try {
      return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (e) {
      return false;
    }
  }

  function hasClass(el, name) {
    return (' ' + (el.className || '') + ' ').indexOf(' ' + name + ' ') >= 0;
  }

  function addClass(el, name) {
    if (!hasClass(el, name)) {
      el.className = el.className ? el.className + ' ' + name : name;
    }
  }

  function removeClass(el, name) {
    el.className = (' ' + (el.className || '') + ' ').replace(' ' + name + ' ', ' ').replace(/^\s+|\s+$/g, '');
  }

  function setClass(el, name, on) {
    if (on) {
      addClass(el, name);
    } else {
      removeClass(el, name);
    }
  }

  function setVar(el, name, value) {
    if (el.style.setProperty) {
      el.style.setProperty(name, value);
    } else {
      el.style[name] = value;
    }
  }

  function within(node, root) {
    while (node) {
      if (node === root) {
        return true;
      }
      node = node.parentNode;
    }
    return false;
  }

  function resolve(row, thing) {
    if (typeof thing === 'string') {
      return row.querySelector(thing);
    }
    return thing || null;
  }

  function number(value, fallback) {
    return typeof value === 'number' && value > 0 ? value : fallback;
  }

  function swipeDismiss(row, opts) {
    if (!row || typeof row.addEventListener !== 'function') {
      throw new TypeError('AppKit.swipeDismiss: a row element is required');
    }
    if (!opts || typeof opts.onDismiss !== 'function') {
      throw new TypeError('AppKit.swipeDismiss: onDismiss is required');
    }

    var threshold = number(opts.threshold, 40);
    var max = number(opts.max, 72);
    var removeRow = opts.remove !== false;
    var buttonSelector = typeof opts.button === 'string' ? opts.button : DEFAULT_BUTTON;
    // Without opts.content, a .ak-swipe-content inside the row slides; else the row itself.
    var content = opts.content === undefined
      ? (row.querySelector('.ak-swipe-content') || row)
      : (resolve(row, opts.content) || row);
    var button = resolve(row, opts.button === undefined ? DEFAULT_BUTTON : opts.button);

    addClass(row, 'ak-swipe-row');
    addClass(content, 'ak-swipe-content');

    var swipe = null;
    var usedAt = 0;
    var busy = false;
    var timer = null;
    var destroyed = false;

    function paint(dx) {
      setClass(row, 'ak-swipe-active', dx > 0);
      setClass(row, 'ak-swipe-ready', dx >= threshold);
      setVar(row, '--ak-swipe', -dx + 'px');
    }

    function drop() {
      swipe = null;
      paint(0);
    }

    function restore() {
      removeClass(row, 'ak-swipe-leaving');
      removeClass(row, 'ak-swipe-active');
      removeClass(row, 'ak-swipe-ready');
      setVar(row, '--ak-swipe', '0px');
    }

    function neighbourButton() {
      var parent = row.parentNode;
      if (!parent || !parent.children) {
        return null;
      }
      var rows = parent.children;
      var at = -1;
      var i;
      for (i = 0; i < rows.length; i++) {
        if (rows[i] === row) {
          at = i;
        }
      }
      if (at < 0) {
        return null;
      }
      for (i = at + 1; i < rows.length; i++) {
        if (rows[i].querySelector && rows[i].querySelector(buttonSelector)) {
          return rows[i].querySelector(buttonSelector);
        }
      }
      for (i = at - 1; i >= 0; i--) {
        if (rows[i].querySelector && rows[i].querySelector(buttonSelector)) {
          return rows[i].querySelector(buttonSelector);
        }
      }
      return null;
    }

    function fallbackTarget() {
      var fb = opts.focusFallback;
      if (typeof fb === 'string') {
        return document.querySelector(fb);
      }
      return fb || null;
    }

    function finish(keyboard) {
      var target = null;
      if (removeRow) {
        if (keyboard) {
          target = neighbourButton() || fallbackTarget();
        }
        if (row.parentNode) {
          row.parentNode.removeChild(row);
        }
        if (target && typeof target.focus === 'function') {
          target.focus();
        }
      }
      busy = false;
    }

    function fail(err) {
      busy = false;
      if (destroyed) {
        return;
      }
      restore();
      if (typeof opts.onError === 'function') {
        try {
          opts.onError(err);
        } catch (e) {
          // onError is the app's; a throw there must not break the row.
        }
      }
    }

    function call(keyboard) {
      timer = null;
      var result;
      try {
        result = opts.onDismiss();
      } catch (e) {
        fail(e);
        return;
      }
      Promise.resolve(result).then(function () {
        if (!destroyed) {
          finish(keyboard);
        }
      }, fail);
    }

    function dismiss(fromKeyboard) {
      if (busy || destroyed) {
        return;
      }
      busy = true;
      usedAt = Date.now();
      var keyboard = typeof fromKeyboard === 'boolean'
        ? fromKeyboard
        : !!button && document.activeElement === button;
      removeClass(row, 'ak-swipe-active');
      if (reducedMotion()) {
        call(keyboard);
        return;
      }
      addClass(row, 'ak-swipe-leaving');
      timer = setTimeout(function () {
        call(keyboard);
      }, LEAVE_MS);
    }

    function onDown(event) {
      if (busy || event.pointerType === 'mouse' || (button && within(event.target, button))) {
        return;
      }
      swipe = { x: event.clientX, y: event.clientY, dx: 0, on: false };
    }

    function onMove(event) {
      if (!swipe) {
        return;
      }
      var dx = swipe.x - event.clientX;
      var up = Math.abs(event.clientY - swipe.y);
      var vertical = swipe.on ? (up > 40 || up > Math.abs(dx)) : (up > 30 && up > Math.abs(dx) * 2);
      if (vertical) {
        drop();
        return;
      }
      if (!swipe.on && dx > ENGAGE_PX && dx > up) {
        swipe.on = true;
        if (row.setPointerCapture && event.pointerId !== undefined) {
          try { row.setPointerCapture(event.pointerId); } catch (e) { /* not capturable */ }
        }
      }
      if (!swipe.on) {
        return;
      }
      swipe.dx = Math.max(0, Math.min(dx, max));
      paint(swipe.dx);
    }

    function onUp() {
      var done = swipe;
      swipe = null;
      if (!done || !done.on || done.dx < threshold) {
        paint(0);
        return;
      }
      // Keep --ak-swipe where the finger left it: the leaving slide starts from there.
      dismiss(false);
    }

    function onCancel() {
      drop();
    }

    // The click a finger lift may fire after a swipe is not a tap on the row.
    function onClick(event) {
      if (Date.now() - usedAt < CLICK_GUARD_MS) {
        event.stopPropagation();
      }
    }

    function onButton() {
      dismiss();
    }

    row.addEventListener('pointerdown', onDown);
    row.addEventListener('pointermove', onMove);
    row.addEventListener('pointerup', onUp);
    row.addEventListener('pointercancel', onCancel);
    row.addEventListener('click', onClick, true);
    if (button) {
      button.addEventListener('click', onButton);
    }

    return {
      dismiss: dismiss,
      destroy: function () {
        if (destroyed) {
          return;
        }
        destroyed = true;
        if (timer !== null) {
          clearTimeout(timer);
          timer = null;
        }
        row.removeEventListener('pointerdown', onDown);
        row.removeEventListener('pointermove', onMove);
        row.removeEventListener('pointerup', onUp);
        row.removeEventListener('pointercancel', onCancel);
        row.removeEventListener('click', onClick, true);
        if (button) {
          button.removeEventListener('click', onButton);
        }
        swipe = null;
        restore();
      }
    };
  }

  AppKit.swipeDismiss = swipeDismiss;
})();
