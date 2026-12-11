/*
 * AppKit.tray: page side of the notification tray. When the app is in front,
 * delivered notifications and the app badge are stale.
 *
 *   AppKit.tray.clean()   Promise. Only if Notification.permission is 'granted':
 *                         closes every delivered notification and clears the app
 *                         badge. Never asks for permission, never rejects.
 *   AppKit.tray.start()   clean() now, and whenever the page comes to the front
 *                         (visibilitychange to visible, pageshow). Returns stop().
 *
 * Plain ES5. The only global it uses is window.AppKit.
 */
(function () {
  'use strict';

  var AppKit = window.AppKit = window.AppKit || {};

  function clean() {
    return Promise.resolve().then(function () {
      if (typeof Notification === 'undefined' || Notification.permission !== 'granted') {
        return undefined;
      }
      var nav = window.navigator || {};
      var closing = Promise.resolve();
      if (nav.serviceWorker && nav.serviceWorker.ready) {
        closing = Promise.resolve(nav.serviceWorker.ready).then(function (registration) {
          return registration.getNotifications ? registration.getNotifications() : [];
        }).then(function (list) {
          for (var i = 0; i < (list || []).length; i++) {
            try {
              list[i].close();
            } catch (e) { /* best effort */ }
          }
        });
      }
      return closing.then(function () {
        return nav.clearAppBadge ? nav.clearAppBadge() : undefined;
      });
    }).then(function () {}, function () { /* partial support (iOS): nothing here may break the app */ });
  }

  function start() {
    clean();
    function onVisible() {
      if (!document.hidden) {
        clean();
      }
    }
    function onShow() {
      clean();
    }
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('pageshow', onShow);
    return function stop() {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('pageshow', onShow);
    };
  }

  AppKit.tray = { clean: clean, start: start };
}());
