/*
 * AppKit.imageCache: blob URLs for images that need a token, so <img src> cannot load them.
 *
 *   var cache = AppKit.imageCache({
 *     fetch: function (key) {
 *       return fetch('/api/photo/' + encodeURIComponent(key), { headers: { authorization: 'Bearer ' + token } })
 *         .then(function (r) { return r.ok ? r.blob() : null; });
 *     },
 *     max: 100
 *   });
 *   cache.get(key).then(function (url) { img.src = url; });  // blob URL, or null
 *   cache.peek(key);    // blob URL | null | undefined (undefined = not loaded yet)
 *   cache.forget(key);  // revoke and drop one
 *   cache.clear();      // revoke all (sign-out, leaving the screen)
 *
 * The same key shares one request. A missing image (fetch gives null, or an empty
 * blob) is remembered as null. A network error resolves null but forgets the key,
 * so the next get asks again. Past `max` entries the least recently used settled
 * one is evicted and its blob URL revoked.
 *
 * Plain ES5. The only global it adds is window.AppKit.
 */
(function () {
  'use strict';

  var AppKit = window.AppKit = window.AppKit || {};
  if (AppKit.imageCache) {
    return;
  }

  function imageCache(opts) {
    if (!opts || typeof opts.fetch !== 'function') {
      throw new TypeError('AppKit.imageCache: a fetch function is required');
    }
    var max = opts.max > 0 ? opts.max : 100;
    // key -> { done: boolean, url: string|null, promise }. Map order is least recently used first.
    var entries = new Map();

    function revoke(entry) {
      if (entry.url) {
        URL.revokeObjectURL(entry.url);
      }
    }

    function trim() {
      if (entries.size <= max) {
        return;
      }
      var keys = Array.from(entries.keys());
      for (var i = 0; i < keys.length && entries.size > max; i++) {
        var entry = entries.get(keys[i]);
        if (entry.done) {
          revoke(entry);
          entries.delete(keys[i]);
        }
      }
    }

    function load(key) {
      var entry = { done: false, url: null, promise: null };
      entry.promise = Promise.resolve().then(function () {
        return opts.fetch(key);
      }).then(function (blob) {
        var url = blob && blob.size ? URL.createObjectURL(blob) : null;
        if (entries.get(key) !== entry) {
          // Forgotten or cleared while loading: nobody wants this URL.
          if (url) {
            URL.revokeObjectURL(url);
          }
          return null;
        }
        entry.url = url;
        entry.done = true;
        trim();
        return url;
      }, function () {
        // Offline or failed: forget it, so the next get asks again.
        if (entries.get(key) === entry) {
          entries.delete(key);
        }
        return null;
      });
      entries.set(key, entry);
      return entry.promise;
    }

    return {
      get: function (key) {
        var entry = entries.get(key);
        if (!entry) {
          return load(key);
        }
        entries.delete(key);
        entries.set(key, entry);
        return entry.done ? Promise.resolve(entry.url) : entry.promise;
      },
      peek: function (key) {
        var entry = entries.get(key);
        return entry && entry.done ? entry.url : undefined;
      },
      forget: function (key) {
        var entry = entries.get(key);
        if (entry) {
          revoke(entry);
          entries.delete(key);
        }
      },
      clear: function () {
        entries.forEach(revoke);
        entries.clear();
      }
    };
  }

  AppKit.imageCache = imageCache;
})();
