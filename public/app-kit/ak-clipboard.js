/*
 * AppKit.clipboardImage and AppKit.onPasteImage: take a pasted picture.
 *
 *   var file = AppKit.clipboardImage(event.clipboardData);   // first image File, or null
 *
 *   var detach = AppKit.onPasteImage(textarea, function (file, event) {
 *     stage(file);
 *   }, { accept: function (file) { return file.size < 5e6; } });
 *   detach();
 *
 * clipboardImage looks at data.files first, then at data.items with
 * kind 'file' and a type that starts with image/. Text items are skipped.
 * Missing data gives null.
 *
 * onPasteImage adds a 'paste' listener to target. When an image is found (and
 * opts.accept, if given, returns true) it calls event.preventDefault() and then
 * handler(file, event). A paste with only text is left to the browser. The app
 * keeps its own gates (not in a DM, not while sending) inside its handler.
 *
 * Plain ES5. The only global it adds is window.AppKit.
 */
(function () {
  'use strict';

  var AppKit = window.AppKit = window.AppKit || {};
  if (AppKit.clipboardImage) {
    return;
  }

  function isImage(file) {
    return !!file && String(file.type).indexOf('image/') === 0;
  }

  function toArray(list) {
    var out = [];
    if (!list) {
      return out;
    }
    for (var i = 0; i < list.length; i++) {
      out.push(list[i]);
    }
    return out;
  }

  function clipboardImage(data) {
    var files = toArray(data && data.files);
    for (var i = 0; i < files.length; i++) {
      if (isImage(files[i])) {
        return files[i];
      }
    }
    var items = toArray(data && data.items);
    for (var j = 0; j < items.length; j++) {
      var item = items[j];
      if (!item || item.kind !== 'file' || String(item.type).indexOf('image/') !== 0) {
        continue;
      }
      var file = typeof item.getAsFile === 'function' ? item.getAsFile() : null;
      if (isImage(file)) {
        return file;
      }
    }
    return null;
  }

  function onPasteImage(target, handler, opts) {
    if (!target || typeof target.addEventListener !== 'function') {
      throw new TypeError('AppKit.onPasteImage: a target element is required');
    }
    if (typeof handler !== 'function') {
      throw new TypeError('AppKit.onPasteImage: a handler is required');
    }
    var accept = opts && typeof opts.accept === 'function' ? opts.accept : null;

    function onPaste(event) {
      var file = clipboardImage(event && event.clipboardData);
      if (!file || (accept && !accept(file))) {
        return;
      }
      if (event.preventDefault) {
        event.preventDefault();
      }
      handler(file, event);
    }

    target.addEventListener('paste', onPaste);
    return function detach() {
      target.removeEventListener('paste', onPaste);
    };
  }

  AppKit.clipboardImage = clipboardImage;
  AppKit.onPasteImage = onPasteImage;
})();
