/**
 * clock13-constellations.js
 * Draws the constellation ring on a canvas, bent to match the hands.
 *
 * The ring image spaces the zodiac evenly. The hands don't: each one follows
 * its own body's day, so that it crosses the horizon line when it really rises
 * and sets. This bends the ring the same way, so that every body stays in front
 * of its own stars and each part of the zodiac rises on the line.
 *
 * Nothing moves nearer to or further from the center, only around it.
 *
 * Dependencies: ClockConfig, ClockAstro
 */

var ClockConstellations = (function (Config, Astro) {
  'use strict';

  var MAX_SIZE = 1200;       // px; more looks no sharper and takes longer
  var STEPS_PER_SHARE = 360; // resolution of the share → longitude table

  var image = null;
  var source = null;     // { size, pixels, inner, outer } of the image at the size we draw
  var last = null;       // last render, for resize and for when the image loads

  function loadImage() {
    image = new Image();
    image.onload = function () { redraw(); };
    image.src = Config.IMAGE_BASE + '/v2/constellations.png';
  }

  function sourceAt(size) {
    if (source && source.size === size) return source;
    var c = document.createElement('canvas');
    c.width = c.height = size;
    var ctx = c.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, 0, 0, size, size);
    var pixels = ctx.getImageData(0, 0, size, size).data;

    // The stars only fill a band. Note where, so the rest can be skipped.
    var center = (size - 1) / 2, inner = size, outer = 0;
    for (var y = 0; y < size; y++) {
      for (var x = 0; x < size; x++) {
        if (!pixels[(y * size + x) * 4 + 3]) continue;
        var r = Math.sqrt((x - center) * (x - center) + (y - center) * (y - center));
        if (r < inner) inner = r;
        if (r > outer) outer = r;
      }
    }
    source = { size: size, pixels: pixels, inner: Math.max(1, inner - 1), outer: Math.min(center, outer + 1) };
    return source;
  }

  /**
   * Table from share of the trip (-2 to 2) to zodiac longitude.
   * Shares fall steadily as longitude grows. Close to the poles they don't
   * always, and then there is no single answer: returns null.
   */
  function longitudeTable(shareAt) {
    var n = 4 * STEPS_PER_SHARE;
    var table = new Float32Array(n + 1);
    var previous = shareAt(0);
    var travelled = 0;
    for (var lon = 1; lon <= 360; lon++) {
      var next = shareAt(lon % 360);
      var step = Astro.posMod(previous - next, 4); // how far the share fell
      if (step === 0 || step > 1) return null;

      // Fill every table entry that this degree passes over
      var from = Astro.posMod(previous + 2, 4) * STEPS_PER_SHARE;
      for (var i = Math.floor(from); i > from - step * STEPS_PER_SHARE; i--) {
        table[Astro.posMod(i, n)] = lon - 1 + (from - i) / (step * STEPS_PER_SHARE);
      }
      travelled += step;
      previous = next;
    }
    table[n] = table[0];
    return Math.abs(travelled - 4) < 1e-6 ? table : null;
  }

  /**
   * @param {Object} constellations - from ClockAstro.computePlotPositions()
   * @param {number} rotation - the CSS rotation of the ring's element, in degrees.
   *   The canvas is drawn relative to it, so the element's own smooth rotation
   *   keeps carrying the stars along.
   */
  function render(constellations, rotation) {
    last = { constellations: constellations, rotation: rotation };
    if (!image) { loadImage(); return; }
    if (!image.complete || !image.naturalWidth) return;

    var canvas = document.getElementById('constellations-canvas');
    if (!canvas || !canvas.offsetWidth) return;
    var size = Math.min(MAX_SIZE, Math.round(canvas.offsetWidth * (window.devicePixelRatio || 1)));
    canvas.width = canvas.height = size;
    var ctx = canvas.getContext('2d');

    var table = longitudeTable(constellations.shareAt);
    if (!table) {
      ctx.drawImage(image, 0, 0, size, size); // the even ring
      return;
    }

    var art = sourceAt(size);
    var from = art.pixels;
    var output = ctx.createImageData(size, size);
    var to = output.data;
    var center = (size - 1) / 2;

    // Where the horizon curve sits, for each distance from the center
    var lines = new Float32Array(Math.ceil(center) + 2);
    for (var d = 0; d < lines.length; d++) {
      lines[d] = Astro.horizonAngleAt(constellations.half, Math.min(1, (d + 0.5) / center));
    }

    for (var y = 0; y < size; y++) {
      for (var x = 0; x < size; x++) {
        var dx = x - center, dy = y - center;
        var r = Math.sqrt(dx * dx + dy * dy);
        if (r > art.outer || r < art.inner) continue;

        // This pixel's angle on the dial, clockwise from the top, -180..180
        var dial = Math.atan2(dx, -dy) * 180 / Math.PI + rotation;
        dial -= 360 * Math.round(dial / 360);

        // → share of the trip → longitude → place in the evenly spaced image
        var a = Math.abs(dial), line = lines[r | 0];
        var share = a < line ? a / line : 1 + (a - line) / (180 - line);
        var t = ((dial < 0 ? -share : share) + 2) * STEPS_PER_SHARE;
        var i = Math.min(t | 0, table.length - 2), step = table[i + 1] - table[i];
        if (step > 180) step -= 360; else if (step < -180) step += 360;
        var lon = (table[i] + step * (t - i)) * Math.PI / 180;

        var sx = center - r * Math.sin(lon), sy = center - r * Math.cos(lon);
        blend(from, size, sx, sy, to, (y * size + x) * 4);
      }
    }
    ctx.putImageData(output, 0, 0);
  }

  // Copy one pixel, mixed from the four around (x, y)
  function blend(from, size, x, y, to, at) {
    var x0 = Math.min(x | 0, size - 2), y0 = Math.min(y | 0, size - 2);
    var fx = x - x0, fy = y - y0;
    var p = (y0 * size + x0) * 4, q = p + size * 4;
    var w0 = (1 - fx) * (1 - fy) * from[p + 3], w1 = fx * (1 - fy) * from[p + 7];
    var w2 = (1 - fx) * fy * from[q + 3], w3 = fx * fy * from[q + 7];
    var alpha = w0 + w1 + w2 + w3;
    if (alpha < 0.5) return;
    for (var c = 0; c < 3; c++) {
      to[at + c] = (from[p + c] * w0 + from[p + 4 + c] * w1 + from[q + c] * w2 + from[q + 4 + c] * w3) / alpha;
    }
    to[at + 3] = alpha;
  }

  function redraw() {
    if (last) render(last.constellations, last.rotation);
  }

  return {
    render: render,
    redraw: redraw
  };
})(ClockConfig, ClockAstro);
