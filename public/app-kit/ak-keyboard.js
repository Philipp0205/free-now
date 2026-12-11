/*
 * AppKit.keyboard: tells the page where the soft keyboard is.
 *
 *   var kb = AppKit.keyboard.start({ tabbar: '.ak-tabbar', hideTabbar: true, reveal: true });
 *   kb.refresh();   // measure again now
 *   kb.stop();      // remove every listener, the class and the variables
 *
 * Sets on <html>:
 *   --ak-kb-offset   px between the layout viewport bottom and the visual viewport bottom
 *   --ak-vv-height   visual viewport height
 *   --ak-vv-top      visual viewport offset from the top
 *   class ak-kb-open a soft keyboard is open (and, when the tab bar is found, covers it)
 *   class ak-kb-hide-tabbar  (only with hideTabbar, default true) ak-keyboard.css then
 *                    hides .ak-tabbar while ak-kb-open is set
 *
 * reveal (default true): 400 ms after a text field gets focus, or the viewport
 * changes while one has it, the field is scrolled into view with
 * scrollIntoView({ block: 'nearest' }) if the keyboard covers it.
 *
 * Pure rules, for apps and tests:
 *   AppKit.keyboard.offset(layoutHeight, viewportHeight, offsetTop)
 *   AppKit.keyboard.isOpen({ offset, focused, restingHeight, viewportHeight,
 *                            virtualKeyboardHeight, touchUi })
 *   AppKit.keyboard.overlapsTabbar({ barTop, barBottom, layoutHeight, offset, shrunk,
 *                                    virtualKeyboardTop, virtualKeyboardBottom })
 *   AppKit.keyboard.isOpenNow()
 *
 * Plain ES5. The only global it adds is window.AppKit.
 */
(function () {
  'use strict';

  var AppKit = window.AppKit = window.AppKit || {};
  if (AppKit.keyboard) {
    return;
  }

  // Bottom occlusion that counts as a soft keyboard, not browser chrome.
  var OFFSET_MIN = 80;
  // How far the visual viewport must shrink before a touch UI counts as a keyboard.
  var SHRINK_MIN = 120;
  // Wait for the keyboard animation before scrolling the field into view.
  var REVEAL_MS = 400;

  var NOT_TEXT = ['button', 'checkbox', 'color', 'file', 'hidden', 'image', 'radio', 'range', 'reset', 'submit'];

  function offset(layoutHeight, viewportHeight, offsetTop) {
    var value = Number(layoutHeight) - Number(viewportHeight) - Number(offsetTop || 0);
    if (!isFinite(value)) {
      return 0;
    }
    return Math.max(0, Math.round(value));
  }

  function isOpen(s) {
    if (s.offset >= OFFSET_MIN) {
      return true;
    }
    if (s.touchUi && s.virtualKeyboardHeight >= OFFSET_MIN) {
      return true;
    }
    if (!s.touchUi || !s.focused) {
      return false;
    }
    var resting = Number(s.restingHeight);
    var height = Number(s.viewportHeight);
    if (!isFinite(resting) || !isFinite(height)) {
      return false;
    }
    return resting - height >= SHRINK_MIN;
  }

  function overlapsTabbar(s) {
    if (s.barTop === null || s.barTop === undefined || s.barBottom === null || s.barBottom === undefined) {
      return false;
    }
    if (s.offset >= OFFSET_MIN && s.barBottom > s.layoutHeight - s.offset && s.barTop < s.layoutHeight) {
      return true;
    }
    if (s.shrunk >= SHRINK_MIN && s.barBottom >= s.layoutHeight - 2 && s.barTop < s.layoutHeight) {
      return true;
    }
    var top = s.virtualKeyboardTop;
    var bottom = s.virtualKeyboardBottom;
    if (top === null || top === undefined || bottom === null || bottom === undefined) {
      return false;
    }
    if (bottom - top < OFFSET_MIN) {
      return false;
    }
    return top < s.barBottom && bottom > s.barTop;
  }

  function isTextField(node) {
    if (!node || !node.tagName) {
      return false;
    }
    var tag = String(node.tagName).toUpperCase();
    if (tag === 'TEXTAREA') {
      return true;
    }
    return tag === 'INPUT' && NOT_TEXT.indexOf(String(node.type || 'text').toLowerCase()) < 0;
  }

  function isTyping(node) {
    return isTextField(node) || !!(node && node.isContentEditable);
  }

  function touchUi() {
    if (!window.matchMedia) {
      return false;
    }
    if (window.matchMedia('(pointer: coarse)').matches) {
      return true;
    }
    return (navigator.maxTouchPoints || 0) > 0 && !!window.matchMedia('(hover: none)').matches;
  }

  function readVirtualKeyboard() {
    var none = { height: 0, top: null, bottom: null };
    var vk = navigator.virtualKeyboard;
    var rect = vk && vk.boundingRect;
    if (!touchUi() || !rect || !isFinite(rect.height) || rect.height <= 0) {
      return none;
    }
    return { height: rect.height, top: rect.top, bottom: rect.bottom };
  }

  var open = false;
  var running = null;

  function start(opts) {
    var o = opts || {};
    if (running) {
      running.stop();
    }
    var root = document.documentElement;
    var tabbarSelector = typeof o.tabbar === 'string' ? o.tabbar : '.ak-tabbar';
    var hideTabbar = o.hideTabbar !== false;
    var reveal = o.reveal !== false;
    var restingHeight = 0;
    var restingWidth = 0;
    var revealTimer = null;
    var vv = window.visualViewport;
    var vk = navigator.virtualKeyboard;

    function setVar(name, value) {
      root.style.setProperty(name, value);
    }

    function sync() {
      var layoutHeight = window.innerHeight;
      if (!vv) {
        setVar('--ak-kb-offset', '0px');
        setVar('--ak-vv-height', layoutHeight + 'px');
        setVar('--ak-vv-top', '0px');
        open = false;
        root.classList.remove('ak-kb-open');
        return;
      }
      var viewportHeight = vv.height;
      var kbOffset = offset(layoutHeight, viewportHeight, vv.offsetTop);
      var focused = isTyping(document.activeElement);
      var width = window.innerWidth;
      if (!restingHeight || Math.abs(width - restingWidth) > 80 ||
          (!focused && kbOffset < OFFSET_MIN && viewportHeight >= restingHeight - 40)) {
        restingHeight = viewportHeight;
        restingWidth = width;
      }
      var touch = touchUi();
      var virtual = readVirtualKeyboard();
      var isKeyboard = isOpen({
        offset: kbOffset,
        focused: focused,
        restingHeight: restingHeight,
        viewportHeight: viewportHeight,
        virtualKeyboardHeight: virtual.height,
        touchUi: touch
      });
      setVar('--ak-kb-offset', kbOffset + 'px');
      setVar('--ak-vv-top', Math.max(0, Math.round(vv.offsetTop || 0)) + 'px');
      setVar('--ak-vv-height', Math.max(0, Math.round(viewportHeight)) + 'px');

      // With a tab bar on the page the class means "the keyboard covers it".
      var bar = document.querySelector(tabbarSelector);
      var covered = isKeyboard;
      if (bar) {
        var rect = bar.getBoundingClientRect();
        covered = isKeyboard && overlapsTabbar({
          barTop: rect.top,
          barBottom: rect.bottom,
          layoutHeight: layoutHeight,
          offset: kbOffset,
          shrunk: restingHeight - viewportHeight,
          virtualKeyboardTop: virtual.top,
          virtualKeyboardBottom: virtual.bottom
        });
      }
      open = covered;
      if (covered) {
        root.classList.add('ak-kb-open');
      } else {
        root.classList.remove('ak-kb-open');
      }
    }

    function revealField(node) {
      if (node.isConnected === false || document.activeElement !== node) {
        return;
      }
      var rect = node.getBoundingClientRect();
      var top = vv ? vv.offsetTop || 0 : 0;
      var bottom = vv ? top + vv.height : window.innerHeight;
      if ((rect.bottom > bottom || rect.top < top) && node.scrollIntoView) {
        node.scrollIntoView({ block: 'nearest' });
      }
    }

    function scheduleReveal(node) {
      if (!reveal) {
        return;
      }
      window.clearTimeout(revealTimer);
      revealTimer = window.setTimeout(function () { revealField(node); }, REVEAL_MS);
    }

    function onViewport() {
      sync();
      if (isTextField(document.activeElement)) {
        scheduleReveal(document.activeElement);
      }
    }

    function onScroll() {
      sync();
    }

    function onFocusIn(event) {
      if (isTextField(event.target)) {
        scheduleReveal(event.target);
      }
    }

    function onFocusOut() {
      window.setTimeout(sync, 60);
    }

    function onOrientation() {
      restingHeight = 0;
      sync();
    }

    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    window.addEventListener('resize', onViewport);
    window.addEventListener('orientationchange', onOrientation);
    if (vv) {
      vv.addEventListener('resize', onViewport);
      vv.addEventListener('scroll', onScroll);
    }
    if (vk && vk.addEventListener) {
      vk.addEventListener('geometrychange', onViewport);
    }
    if (hideTabbar) {
      root.classList.add('ak-kb-hide-tabbar');
    }
    sync();

    var handle = {
      refresh: sync,
      stop: function () {
        if (running !== handle) {
          return;
        }
        running = null;
        window.clearTimeout(revealTimer);
        document.removeEventListener('focusin', onFocusIn);
        document.removeEventListener('focusout', onFocusOut);
        window.removeEventListener('resize', onViewport);
        window.removeEventListener('orientationchange', onOrientation);
        if (vv) {
          vv.removeEventListener('resize', onViewport);
          vv.removeEventListener('scroll', onScroll);
        }
        if (vk && vk.removeEventListener) {
          vk.removeEventListener('geometrychange', onViewport);
        }
        open = false;
        root.classList.remove('ak-kb-open');
        root.classList.remove('ak-kb-hide-tabbar');
        root.style.removeProperty('--ak-kb-offset');
        root.style.removeProperty('--ak-vv-height');
        root.style.removeProperty('--ak-vv-top');
      }
    };
    running = handle;
    return handle;
  }

  AppKit.keyboard = {
    start: start,
    offset: offset,
    isOpen: isOpen,
    overlapsTabbar: overlapsTabbar,
    isOpenNow: function () { return open; }
  };
})();
