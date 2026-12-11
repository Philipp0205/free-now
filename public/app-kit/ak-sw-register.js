/*
 * AppKit.sw: registers the app's service worker and reports updates. Page side.
 *
 *   AppKit.sw.register({ url: '/sw.js', scope: '/', onUpdate: function (update) {
 *     // show your own "update available" UI, and on the user's tap:
 *     update.apply();
 *   } });
 *
 * register(opts) returns a Promise of the ServiceWorkerRegistration, or null
 * when service workers are unsupported or registering fails. It never rejects:
 * the page works without a worker. Defaults: url '/sw.js', scope '/'. It waits
 * for the window load event first, if the page has not finished loading.
 *
 * onUpdate({ registration, apply }) is called when a new worker is installed
 * and waiting while an older worker already controls the page. It is never
 * called on the very first install, and at most once per waiting worker.
 * update.apply() asks the waiting worker to take over (message SKIP_WAITING,
 * which ak-sw.js handles) and reloads the page once when the controller
 * changes. An app may skip apply() and let the update land on the next visit.
 *
 * AppKit.sw.applyUpdate(registration) is the same action for a registration.
 *
 * AppKit.sw.autoReload({ canReload, checkEveryMs, waitMs, retryMs, onWaiting }) is
 * opt-in and separate: register() is unchanged without it. It looks for a new
 * build (throttled to checkEveryMs, 60000 by default, and when the page becomes
 * visible), lets a waiting worker take over when canReload() allows (SKIP_WAITING),
 * and reloads once when a new worker takes over: at once if canReload() is true,
 * else every retryMs until it is. The first worker to claim an uncontrolled page
 * is an install and does not reload. canReload defaults to "not typing in a text
 * field"; the app adds its own rules (open chat, unsent drafts). It returns
 * { checkNow({ force }), holdReload(), retry(), pending, stop }. checkNow never
 * rejects and resolves true when a new build is installed (waitMs at most).
 * holdReload() returns a release function (a pull-to-refresh holds its spinner).
 * AppKit.sw.isTypingTarget(node) is the default rule.
 *
 * Plain ES5. The only global it adds is window.AppKit.
 */
(function () {
  'use strict';

  var AppKit = window.AppKit = window.AppKit || {};
  if (AppKit.sw) {
    return;
  }

  var reloading = false;

  function applyUpdate(registration) {
    var container = navigator.serviceWorker;
    var waiting = registration && registration.waiting;
    if (!container || !waiting) {
      return;
    }
    container.addEventListener('controllerchange', function () {
      if (reloading) {
        return;
      }
      reloading = true;
      location.reload();
    });
    waiting.postMessage({ type: 'SKIP_WAITING' });
  }

  function watch(registration, onUpdate) {
    var seen = [];

    function report(worker) {
      // A first install has no controller. Only an update is reported.
      if (!worker || !navigator.serviceWorker.controller || seen.indexOf(worker) >= 0) {
        return;
      }
      seen.push(worker);
      if (typeof onUpdate === 'function') {
        onUpdate({
          registration: registration,
          apply: function () { applyUpdate(registration); }
        });
      }
    }

    report(registration.waiting);
    registration.addEventListener('updatefound', function () {
      var worker = registration.installing;
      if (!worker) {
        return;
      }
      worker.addEventListener('statechange', function () {
        if (worker.state === 'installed') {
          report(worker);
        }
      });
    });
  }

  function register(opts) {
    var o = opts || {};
    if (!navigator.serviceWorker) {
      return null;
    }

    function run() {
      return navigator.serviceWorker
        .register(o.url || '/sw.js', { scope: o.scope || '/' })
        .then(function (registration) {
          watch(registration, o.onUpdate);
          return registration;
        })
        .then(null, function () { return null; });
    }

    if (document.readyState === 'complete') {
      return run();
    }
    return new Promise(function (resolve) {
      window.addEventListener('load', function () { resolve(run()); });
    });
  }

  var NOT_TEXT = ['button', 'checkbox', 'color', 'file', 'hidden', 'image', 'radio', 'range', 'reset', 'submit'];

  // A field the person types into: a textarea, a text-like input or an editable element.
  function isTypingTarget(node) {
    if (!node) {
      return false;
    }
    var tag = String(node.tagName || '').toUpperCase();
    if (tag === 'TEXTAREA') {
      return true;
    }
    if (tag === 'INPUT') {
      return NOT_TEXT.indexOf(String(node.type || 'text').toLowerCase()) < 0;
    }
    return !!node.isContentEditable;
  }

  var auto = null;

  function autoReload(opts) {
    var o = opts || {};
    var container = navigator.serviceWorker;
    var checkEveryMs = typeof o.checkEveryMs === 'number' ? o.checkEveryMs : 60000;
    var waitMs = typeof o.waitMs === 'number' ? o.waitMs : 5000;
    var retryMs = typeof o.retryMs === 'number' ? o.retryMs : 1000;
    var canReload = typeof o.canReload === 'function' ? o.canReload : function () {
      return !isTypingTarget(document.activeElement);
    };

    if (auto) {
      auto.stop();
    }
    if (!container) {
      return {
        checkNow: function () { return Promise.resolve(false); },
        holdReload: function () { return function () {}; },
        retry: function () { return false; },
        pending: false,
        stop: function () {}
      };
    }

    var controlled = !!container.controller;
    var pending = false;
    var holds = 0;
    var stopped = false;
    var retryTimer = null;
    var lastCheckAt = Date.now();
    var inflight = null;
    var posted = [];
    var reported = [];
    var watched = [];

    function allowed() {
      try {
        return !!canReload();
      } catch (ignored) {
        return false;
      }
    }

    function scheduleRetry() {
      if (retryTimer !== null || stopped) {
        return;
      }
      retryTimer = setTimeout(function () {
        retryTimer = null;
        retry();
      }, retryMs);
    }

    // A waiting worker that the page may let take over: ask it, as applyUpdate does.
    function tryActivate(registration) {
      var worker = registration && registration.waiting;
      if (!worker || !container.controller) {
        return false;
      }
      if (posted.indexOf(worker) >= 0) {
        return true;
      }
      if (!allowed()) {
        scheduleRetry();
        return false;
      }
      posted.push(worker);
      worker.postMessage({ type: 'SKIP_WAITING' });
      return true;
    }

    // Reload once a new worker has taken over, if it is safe. Otherwise look again soon.
    function apply() {
      if (!pending || holds > 0 || reloading || stopped) {
        return false;
      }
      if (!allowed()) {
        scheduleRetry();
        return false;
      }
      reloading = true;
      location.reload();
      return true;
    }

    function retry() {
      if (stopped) {
        return false;
      }
      if (registrationNow) {
        tryActivate(registrationNow);
      }
      return apply();
    }

    var registrationNow = null;

    function report(registration, worker) {
      if (!worker || !container.controller || reported.indexOf(worker) >= 0) {
        return;
      }
      reported.push(worker);
      if (typeof o.onWaiting === 'function') {
        o.onWaiting(registration);
      }
      tryActivate(registration);
    }

    function watchRegistration(registration) {
      registrationNow = registration;
      if (!registration || watched.indexOf(registration) >= 0) {
        return;
      }
      watched.push(registration);
      report(registration, registration.waiting);
      registration.addEventListener('updatefound', function () {
        var worker = registration.installing;
        if (!worker) {
          return;
        }
        worker.addEventListener('statechange', function () {
          if (worker.state === 'installed') {
            report(registration, worker);
          }
        });
      });
    }

    function getRegistration() {
      if (registrationNow) {
        return Promise.resolve(registrationNow);
      }
      return Promise.resolve(container.getRegistration()).then(function (found) {
        if (found && !stopped) {
          watchRegistration(found);
        }
        return found || null;
      });
    }

    function onControllerChange() {
      var was = controlled;
      controlled = true;
      // The first worker to claim an uncontrolled page is an install, not an update.
      if (!was) {
        return;
      }
      pending = true;
      apply();
    }

    // Resolves true once the new build is installed (and taking over), false if it failed or took too long.
    function untilReady(worker) {
      return new Promise(function (resolve) {
        var done = false;
        var timer = null;
        function finish(value) {
          if (done) {
            return;
          }
          done = true;
          clearTimeout(timer);
          if (worker.removeEventListener) {
            worker.removeEventListener('statechange', look);
          }
          resolve(value);
        }
        function look() {
          if (worker.state === 'activated') {
            finish(true);
          } else if (worker.state === 'redundant') {
            finish(false);
          } else if (worker.state === 'installed' && !tryActivate(registrationNow)) {
            // Installed, but the page is not ready to switch yet: it will, once it can.
            finish(true);
          }
        }
        worker.addEventListener('statechange', look);
        timer = setTimeout(function () { finish(false); }, waitMs);
        look();
      });
    }

    function check() {
      return getRegistration().then(function (registration) {
        if (!registration) {
          return false;
        }
        // A dead connection must not hold a spinner: give up after waitMs.
        return new Promise(function (resolve) {
          var timer = setTimeout(resolve, waitMs);
          Promise.resolve(registration.update()).then(function () {
            clearTimeout(timer);
            resolve();
          }, function () {
            clearTimeout(timer);
            resolve();
          });
        }).then(function () {
          var worker = registration.installing || registration.waiting;
          return worker ? untilReady(worker) : false;
        });
      }).then(null, function () { return false; });
    }

    function checkNow(options) {
      if (stopped) {
        return Promise.resolve(false);
      }
      if (inflight) {
        return inflight;
      }
      var force = !!(options && options.force);
      var at = Date.now();
      if (!force && at >= lastCheckAt && at - lastCheckAt < checkEveryMs) {
        return Promise.resolve(false);
      }
      lastCheckAt = at;
      var run = check().then(function (value) {
        inflight = null;
        return value;
      });
      inflight = run;
      return run;
    }

    function onVisible() {
      if (document.visibilityState === 'visible') {
        checkNow();
      }
    }

    container.addEventListener('controllerchange', onControllerChange);
    document.addEventListener('visibilitychange', onVisible);
    getRegistration();

    var handle = {
      checkNow: checkNow,
      // Keep a found build from reloading the page until the returned function is called.
      holdReload: function () {
        holds += 1;
        var released = false;
        return function () {
          if (released) {
            return;
          }
          released = true;
          holds -= 1;
          apply();
        };
      },
      retry: retry,
      stop: function () {
        if (stopped) {
          return;
        }
        stopped = true;
        clearTimeout(retryTimer);
        retryTimer = null;
        container.removeEventListener('controllerchange', onControllerChange);
        document.removeEventListener('visibilitychange', onVisible);
        if (auto === handle) {
          auto = null;
        }
      }
    };
    Object.defineProperty(handle, 'pending', { get: function () { return pending; }, enumerable: true });
    auto = handle;
    return handle;
  }

  AppKit.sw = {
    register: register,
    applyUpdate: applyUpdate,
    autoReload: autoReload,
    isTypingTarget: isTypingTarget
  };
})();
