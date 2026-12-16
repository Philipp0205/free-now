/*
 * AppKitSW.push: Web Push display and click handling for the app's service
 * worker. Worker side. Load it after ak-sw.js and call it at the top level of
 * sw.js (browsers only accept event listeners added while the script first runs):
 *
 *   importScripts('/app-kit/ak-sw.js');
 *   importScripts('/app-kit/ak-sw-push.js');
 *   AppKitSW.push({
 *     fallback: { title: 'My app', body: 'Something happened', url: '/', tag: 'app' },
 *     icon: '/icons/icon-192.png',
 *     badge: '/icons/badge-96.png',
 *     ackUrl: '/api/push/ack',
 *     renotify: true
 *   });
 *
 * push: the payload is JSON { title, body, url, tag, id }; missing fields (or a
 * payload that is not JSON) come from `fallback`. Delivered notifications with
 * the same tag are closed, the new one is shown, the app badge is set to the
 * number of delivered notifications, and when `ackUrl` and `id` are both set
 * { id } is POSTed there. The ack is retried after 1 s, 3 s and 9 s on a network
 * error or a 5xx, never on a 4xx, and never rejects. A failed show sends no ack.
 * Chrome sometimes resolves showNotification without keeping the notification, so
 * a show that is missing from getNotifications is repeated after 100 ms (3 shows max).
 *
 * Counted pushes (chat batches): the payload may also carry { count, preview, add }.
 * With a positive count the worker reads the delivered notification for the tag
 * first; total = count, plus that note's data.count when add is true. A total above
 * 1 shows "<total> new messages" and, with a preview, a second line with it. The
 * total is stored in data.count. A push without count keeps the delivered note's
 * data.count, so the running count survives a mention.
 *
 * notificationclick: closes the notification and the others with the same
 * data.url, syncs the badge, then posts { type: 'open-url', url } to an open
 * same-origin window (a controlled one first) and focuses it, or opens one.
 * client.navigate is only the fallback when the client has no postMessage.
 *
 * Coexists with AppKitSW.setup. Plain ES5. Adds only self.AppKitSW.push.
 */
(function () {
  'use strict';

  var ACK_DELAYS = [1000, 3000, 9000];

  var root = self.AppKitSW = self.AppKitSW || {};
  if (root.push) {
    return;
  }

  function str(value, fallback) {
    return typeof value === 'string' && value !== '' ? value : fallback;
  }

  /* Best effort: close delivered notifications for which keep() is not false. Never rejects. */
  function closeDelivered(filter, test) {
    return Promise.resolve().then(function () {
      return self.registration.getNotifications(filter);
    }).then(function (list) {
      for (var i = 0; i < list.length; i++) {
        try {
          if (test(list[i])) {
            list[i].close();
          }
        } catch (e) { /* best effort */ }
      }
    }).catch(function () { /* getNotifications is best effort on iOS */ });
  }

  /* Close delivered notifications with this tag. If any were closed, wait briefly so the async close cannot hit the replacement. */
  function closeSameTag(tag) {
    var closed = 0;
    return closeDelivered({ tag: tag }, function () { closed++; return true; }).then(function () {
      return closed ? wait(50) : undefined;
    });
  }

  /* The data.count of the first delivered notification with this tag, else 0. Best effort, never rejects. */
  function deliveredCount(tag) {
    if (!tag) {
      return Promise.resolve(0);
    }
    return Promise.resolve().then(function () {
      return self.registration.getNotifications({ tag: tag });
    }).then(function (list) {
      var n = list && list[0] && list[0].data && list[0].data.count;
      return typeof n === 'number' && n > 0 ? n : 0;
    }).catch(function () { return 0; });
  }

  /* Sets shown.data.count and, for a counted push, the "N new messages" body with the preview line. */
  function applyCount(shown, data, shownCount) {
    var count = typeof data.count === 'number' && data.count > 0 ? data.count : 0;
    if (!count) {
      if (shownCount) {
        shown.data.count = shownCount;
      }
      return;
    }
    var total = (data.add === true ? shownCount : 0) + count;
    shown.data.count = total;
    if (total > 1) {
      shown.body = total + ' new messages' + (str(data.preview, '') ? '\n' + data.preview : '');
    }
  }

  /* Badge = delivered notifications left (not counting `closing`), cleared when none. Never rejects. */
  function syncBadge(closing) {
    return Promise.resolve().then(function () {
      return self.registration.getNotifications();
    }).then(function (list) {
      var left = 0;
      for (var i = 0; i < list.length; i++) {
        if (list[i] !== closing) {
          left++;
        }
      }
      var nav = self.navigator || {};
      if (left > 0) {
        return nav.setAppBadge ? nav.setAppBadge(left) : undefined;
      }
      return nav.clearAppBadge ? nav.clearAppBadge() : undefined;
    }).catch(function () { /* the badge is best effort */ });
  }

  function wait(ms) {
    return new Promise(function (resolve) { self.setTimeout(resolve, ms); });
  }

  /* True when a delivered notification matches shown (same tag, else same title and body). Resolves true if getNotifications rejects. */
  function isKept(title, shown) {
    return Promise.resolve().then(function () {
      return self.registration.getNotifications(shown.tag ? { tag: shown.tag } : undefined);
    }).then(function (list) {
      for (var i = 0; i < list.length; i++) {
        if (shown.tag || (list[i].title === title && list[i].body === shown.body)) {
          return true;
        }
      }
      return false;
    }, function () { return true; });
  }

  /* showNotification, then re-show (after 100 ms, at most 3 shows) while the notification is missing. A rejected show rejects. */
  function showKept(title, shown) {
    function attempt(n) {
      return self.registration.showNotification(title, shown).then(function () {
        return isKept(title, shown);
      }).then(function (kept) {
        if (kept || n >= 3) {
          return undefined;
        }
        return wait(100).then(function () { return attempt(n + 1); });
      });
    }
    return attempt(1);
  }

  /* Resolves 'ok', 'rejected' (4xx) or 'gave_up'. Never rejects. */
  function ack(url, id) {
    function attempt(n) {
      return Promise.resolve().then(function () {
        return self.fetch(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ id: id })
        });
      }).then(function (response) {
        if (response.status < 400) {
          return 'ok';
        }
        return response.status < 500 ? 'rejected' : again(n);
      }, function () {
        return again(n);
      });
    }
    function again(n) {
      if (n >= ACK_DELAYS.length) {
        return 'gave_up';
      }
      return wait(ACK_DELAYS[n]).then(function () { return attempt(n + 1); });
    }
    return attempt(0).catch(function () { return 'gave_up'; });
  }

  function sameOrigin(url) {
    try {
      return new URL(url, self.location.origin).origin === self.location.origin;
    } catch (e) {
      return false;
    }
  }

  /* The first same-origin window that can be focused, or null. */
  function pickClient(clients) {
    for (var i = 0; i < clients.length; i++) {
      if (sameOrigin(clients[i].url) && 'focus' in clients[i]) {
        return clients[i];
      }
    }
    return null;
  }

  /* Controlled windows first (the matchAll default), then any same-origin window. */
  function findClient() {
    return self.clients.matchAll({ type: 'window' }).then(function (clients) {
      return pickClient(clients) || self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(pickClient);
    });
  }

  /* Tell the open window to go to the target (postMessage), then focus it. navigate is only the fallback. */
  function openTarget(target) {
    return findClient().then(function (client) {
      if (!client) {
        return self.clients.openWindow(target);
      }
      var moved = Promise.resolve();
      if (typeof client.postMessage === 'function') {
        try {
          client.postMessage({ type: 'open-url', url: target });
        } catch (e) { /* tolerated */ }
      } else if (client.url !== target && sameOrigin(target) && 'navigate' in client) {
        moved = Promise.resolve().then(function () { return client.navigate(target); }).catch(function () { /* tolerated */ });
      }
      return moved.then(function () { return client.focus(); });
    });
  }

  root.push = function (options) {
    var opts = options || {};
    var fb = opts.fallback || {};
    var fallback = {
      title: str(fb.title, 'Notification'),
      body: typeof fb.body === 'string' ? fb.body : '',
      url: str(fb.url, '/'),
      tag: typeof fb.tag === 'string' ? fb.tag : ''
    };

    self.addEventListener('push', function (event) {
      var data = {};
      try {
        data = (event.data && event.data.json()) || {};
      } catch (e) { /* keep the fallback copy */ }
      if (data === null || typeof data !== 'object') {
        data = {};
      }
      var title = str(data.title, fallback.title);
      var tag = typeof data.tag === 'string' ? data.tag : fallback.tag;
      var url = str(data.url, fallback.url);
      var id = typeof data.id === 'string' || typeof data.id === 'number' ? String(data.id) : '';
      var shown = {
        body: typeof data.body === 'string' ? data.body : fallback.body,
        data: { url: url, tag: tag }
      };
      if (opts.icon) {
        shown.icon = opts.icon;
      }
      if (opts.badge) {
        shown.badge = opts.badge;
      }
      if (tag) {
        shown.tag = tag;
        if (opts.renotify) {
          shown.renotify = true;
        }
      }
      // Ack only a notification that was actually shown: a rejected show sends nothing.
      event.waitUntil(
        deliveredCount(tag).then(function (shownCount) {
          applyCount(shown, data, shownCount);
          return tag ? closeSameTag(tag) : undefined;
        })
          .then(function () { return showKept(title, shown); })
          .then(function () { return syncBadge(); })
          .then(function () {
            return opts.ackUrl && id ? ack(opts.ackUrl, id) : 'skipped';
          })
      );
    });

    self.addEventListener('notificationclick', function (event) {
      var clicked = event.notification;
      clicked.close();
      var url = clicked.data && clicked.data.url;
      var target = new URL(url || '/', self.location.origin).href;
      event.waitUntil(
        (url ? closeDelivered(undefined, function (note) {
          return note !== clicked && note.data && note.data.url === url;
        }) : Promise.resolve()).then(function () {
          return Promise.all([openTarget(target), syncBadge(clicked)]);
        })
      );
    });
  };
}());
