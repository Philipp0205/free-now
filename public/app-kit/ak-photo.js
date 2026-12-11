/*
 * AppKit.photo: shrink a picked phone photo before it is uploaded.
 *
 *   AppKit.photo.shrink(file, {
 *     maxEdge: 1600,                         // long edge in px
 *     maxBytes: 400 * 1024,                  // size budget
 *     types: ['image/webp', 'image/jpeg'],   // tried in order, the first the browser can encode
 *     messages: { unreadable: '...', heic: '...', tooBig: '...' }   // English defaults
 *   }).then(function (blob) { upload(blob); }, function (err) { show(err.message); });
 *
 *   AppKit.photo.fitEdge(width, height, max)  // pure: { width, height }, never enlarges
 *
 * The file is decoded with createImageBitmap, or with <img> and decode() when
 * that fails. It is drawn on white (a transparent PNG stays white, not black).
 * Per type the quality goes from 0.82 down to 0.4; when no type fits, the edge
 * shrinks by 0.75 and it tries again, 4 attempts in all. The error messages are
 * friendly and safe to show. A HEIC the browser cannot read has its own message.
 *
 * Plain ES5. The only global it adds is window.AppKit.
 */
(function () {
  'use strict';

  var AppKit = window.AppKit = window.AppKit || {};
  if (AppKit.photo) {
    return;
  }

  var DEFAULT_MESSAGES = {
    unreadable: 'That photo could not be read. Try another one.',
    heic: 'This phone photo format (HEIC) cannot be read here. Choose a JPEG or PNG photo instead.',
    tooBig: 'That photo is still too big after shrinking. Try another one.'
  };
  var ATTEMPTS = 4;

  function fitEdge(width, height, max) {
    var scale = Math.min(1, max / Math.max(width, height));
    return {
      width: Math.max(1, Math.round(width * scale)),
      height: Math.max(1, Math.round(height * scale))
    };
  }

  function looksLikeHeic(file) {
    return /hei[cf]/i.test(file.type || '') || /\.hei[cf]$/i.test(file.name || '');
  }

  function decodeWithImg(file) {
    var url = URL.createObjectURL(file);
    var img = new window.Image();
    img.src = url;
    return Promise.resolve(img.decode()).then(function () {
      window.setTimeout(function () { URL.revokeObjectURL(url); }, 0);
      return img;
    }, function (err) {
      window.setTimeout(function () { URL.revokeObjectURL(url); }, 0);
      throw err;
    });
  }

  function decode(file) {
    if (typeof window.createImageBitmap === 'function') {
      return Promise.resolve().then(function () {
        return window.createImageBitmap(file);
      }).then(null, function () {
        return decodeWithImg(file);
      });
    }
    return decodeWithImg(file);
  }

  function toBlob(canvas, type, quality) {
    return new Promise(function (resolve) {
      canvas.toBlob(resolve, type, quality);
    });
  }

  // The qualities to try: 0.82 down to 0.4 in steps of 0.1.
  function qualities() {
    var list = [0.82];
    var q = 0.82;
    while (q > 0.4) {
      q = Math.max(0.4, Math.round((q - 0.1) * 100) / 100);
      list.push(q);
    }
    return list;
  }

  // One type: lower the quality until it fits. null when the browser cannot encode the type or nothing fits.
  function encodeType(canvas, type, maxBytes) {
    var steps = qualities();
    function attempt(index) {
      return toBlob(canvas, type, steps[index]).then(function (blob) {
        if (!blob || blob.type !== type) {
          return null;
        }
        if (blob.size <= maxBytes) {
          return blob;
        }
        return index + 1 < steps.length ? attempt(index + 1) : null;
      });
    }
    return attempt(0);
  }

  function encode(canvas, types, maxBytes) {
    function next(index) {
      if (index >= types.length) {
        return Promise.resolve(null);
      }
      return encodeType(canvas, types[index], maxBytes).then(function (blob) {
        return blob || next(index + 1);
      });
    }
    return next(0);
  }

  function drawScaled(image, width, height, edge) {
    var size = fitEdge(width, height, edge);
    var canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, size.width, size.height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, 0, 0, size.width, size.height);
    return canvas;
  }

  function shrink(file, opts) {
    var o = opts || {};
    var maxEdge = o.maxEdge > 0 ? o.maxEdge : 1600;
    var maxBytes = o.maxBytes > 0 ? o.maxBytes : 400 * 1024;
    var types = o.types && o.types.length ? o.types : ['image/webp', 'image/jpeg'];
    var messages = {};
    var key;
    for (key in DEFAULT_MESSAGES) {
      messages[key] = (o.messages && o.messages[key]) || DEFAULT_MESSAGES[key];
    }
    if (!file) {
      return Promise.reject(new Error(messages.unreadable));
    }

    return decode(file).then(function (image) {
      var width = image.width || image.naturalWidth;
      var height = image.height || image.naturalHeight;
      if (!width || !height) {
        if (image.close) {
          image.close();
        }
        throw new Error('empty');
      }
      return { image: image, width: width, height: height };
    }).then(null, function () {
      throw new Error(looksLikeHeic(file) ? messages.heic : messages.unreadable);
    }).then(function (source) {
      function attempt(n, edge) {
        if (n >= ATTEMPTS) {
          throw new Error(messages.tooBig);
        }
        var canvas = drawScaled(source.image, source.width, source.height, edge);
        return encode(canvas, types, maxBytes).then(function (blob) {
          return blob || attempt(n + 1, Math.round(edge * 0.75));
        });
      }
      function done() {
        if (source.image.close) {
          source.image.close();
        }
      }
      return Promise.resolve().then(function () {
        return attempt(0, maxEdge);
      }).then(function (blob) {
        done();
        return blob;
      }, function (err) {
        done();
        throw err;
      });
    });
  }

  AppKit.photo = { shrink: shrink, fitEdge: fitEdge };
})();
