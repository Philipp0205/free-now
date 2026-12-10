/*
 * AppKit.chatLinks: find http and https links in a message and show them as
 * anchors. Used by AppKit.chat when mount gets { links: true }.
 *
 *   AppKit.chatLinks.find(text)        // [{ start, end, url }], in order; url === text.slice(start, end)
 *   AppKit.chatLinks.render(el, text)  // fills el with text nodes and <a> elements
 *
 * Only http and https become links (never javascript: or data:). Trailing
 * . , ; : ! ? ' are not part of a link, and neither is a closing ) or ] that
 * has no opener inside the link. A link glued to a word character before it
 * is skipped. Anchors get target="_blank" and rel="noopener noreferrer". Text
 * always goes in as text nodes, never as HTML.
 *
 * Plain ES5. The only global it adds is window.AppKit.
 */
(function () {
  'use strict';

  var AppKit = window.AppKit = window.AppKit || {};
  if (AppKit.chatLinks) {
    return;
  }

  // Up to the first space or a character that could break out of an attribute or a tag.
  var CANDIDATE = /https?:\/\/[^\s<>"`\\^{}|]+/gi;
  var TRAILING = ".,;:!?'";
  var CLOSERS = { ')': '(', ']': '[' };
  var WORD = /[A-Za-z0-9_]/;

  function count(text, ch) {
    var n = 0;
    for (var i = 0; i < text.length; i++) {
      if (text.charAt(i) === ch) {
        n += 1;
      }
    }
    return n;
  }

  function urlEnd(raw) {
    var end = raw.length;
    while (end > 0) {
      var last = raw.charAt(end - 1);
      if (TRAILING.indexOf(last) >= 0) {
        end -= 1;
        continue;
      }
      var open = CLOSERS[last];
      if (open) {
        var head = raw.slice(0, end);
        if (count(head, last) > count(head, open)) {
          end -= 1;
          continue;
        }
      }
      break;
    }
    return end;
  }

  function hasLetterOrDigit(host) {
    // Any non-ASCII character counts as a letter (internationalised hosts).
    return /[A-Za-z0-9]|[^\x00-\x7F]/.test(host);
  }

  function isWebUrl(value) {
    try {
      var url = new URL(value);
      return (url.protocol === 'http:' || url.protocol === 'https:') && hasLetterOrDigit(url.hostname);
    } catch (e) {
      return false;
    }
  }

  function find(text) {
    var source = text === null || text === undefined ? '' : String(text);
    var found = [];
    var re = new RegExp(CANDIDATE.source, 'gi');
    var hit;
    while ((hit = re.exec(source)) !== null) {
      if (hit.index > 0 && WORD.test(source.charAt(hit.index - 1))) {
        continue;
      }
      var url = hit[0].slice(0, urlEnd(hit[0]));
      if (!isWebUrl(url)) {
        continue;
      }
      found.push({ start: hit.index, end: hit.index + url.length, url: url });
    }
    return found;
  }

  function render(el, text) {
    var source = text === null || text === undefined ? '' : String(text);
    el.textContent = '';
    var links = find(source);
    var at = 0;
    for (var i = 0; i < links.length; i++) {
      var link = links[i];
      if (link.start > at) {
        el.appendChild(document.createTextNode(source.slice(at, link.start)));
      }
      var a = document.createElement('a');
      a.setAttribute('href', link.url);
      a.setAttribute('target', '_blank');
      a.setAttribute('rel', 'noopener noreferrer');
      a.textContent = link.url;
      el.appendChild(a);
      at = link.end;
    }
    if (at < source.length) {
      el.appendChild(document.createTextNode(source.slice(at)));
    }
  }

  AppKit.chatLinks = { find: find, render: render };
})();
