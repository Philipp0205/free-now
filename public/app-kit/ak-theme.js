/*
 * AppKit.theme: the person's colour scheme choice: system, dark or light.
 *
 *   AppKit.theme.get();                 // 'system' | 'dark' | 'light'
 *   AppKit.theme.set('dark');           // saves it and applies it
 *   AppKit.theme.apply();               // html[data-ak-scheme], then AppKit.themeColor.start()
 *   AppKit.theme.control({ labels: { system: 'Auto', dark: 'Dark', light: 'Light' } });
 *   AppKit.theme.configure({ storageKey: 'my-theme' });   // default 'ak-theme'
 *
 * 'system' removes data-ak-scheme, so the phone setting wins. A missing or
 * invalid stored value is 'system'. Storage errors (private mode) are ignored.
 * control() returns a .ak-segment element with three .ak-segment-btn buttons
 * (aria-pressed marks the current one). Put the control in the app's settings.
 *
 * To avoid a flash, apply as early as possible: after this script, in the <head>,
 * call AppKit.theme.apply() (load the script without defer for that).
 *
 * Plain ES5. The only global it adds is window.AppKit.
 */
(function () {
  'use strict';

  var AppKit = window.AppKit = window.AppKit || {};
  if (AppKit.theme) {
    return;
  }

  var CHOICES = ['system', 'dark', 'light'];
  var storageKey = 'ak-theme';
  var memory = 'system';

  function valid(choice) {
    return CHOICES.indexOf(choice) >= 0 ? choice : 'system';
  }

  function get() {
    try {
      return valid(window.localStorage.getItem(storageKey));
    } catch (ignored) {
      return memory;
    }
  }

  function apply() {
    var root = document.documentElement;
    var choice = get();
    if (choice === 'system') {
      root.removeAttribute('data-ak-scheme');
    } else {
      root.setAttribute('data-ak-scheme', choice);
    }
    if (AppKit.themeColor && AppKit.themeColor.start) {
      AppKit.themeColor.start();
    }
  }

  function set(choice) {
    memory = valid(choice);
    try {
      window.localStorage.setItem(storageKey, memory);
    } catch (ignored) {
      // Private mode: the choice then lasts for this page only (kept in memory).
    }
    apply();
  }

  function configure(opts) {
    if (opts && typeof opts.storageKey === 'string' && opts.storageKey) {
      storageKey = opts.storageKey;
    }
  }

  function control(opts) {
    var labels = (opts && opts.labels) || {};
    var defaults = { system: 'System', dark: 'Dark', light: 'Light' };
    var el = document.createElement('div');
    el.className = 'ak-segment';
    el.style.gridTemplateColumns = 'repeat(3, 1fr)';
    var buttons = [];

    function mark() {
      var current = get();
      for (var i = 0; i < buttons.length; i++) {
        buttons[i].setAttribute('aria-pressed', CHOICES[i] === current ? 'true' : 'false');
      }
    }

    CHOICES.forEach(function (choice) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ak-segment-btn';
      btn.appendChild(document.createTextNode(typeof labels[choice] === 'string' ? labels[choice] : defaults[choice]));
      btn.addEventListener('click', function () {
        set(choice);
        mark();
      });
      buttons.push(btn);
      el.appendChild(btn);
    });
    mark();
    return el;
  }

  AppKit.theme = { get: get, set: set, apply: apply, control: control, configure: configure };
})();
