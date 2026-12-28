/* Browser renderer for the Android nav: two independent backdrop roots plus a capsule SDF. */
(function (global) {
  'use strict';
  var bar = document.getElementById('tabbar');
  if (!bar || !global.CSS || !global.CSS.supports('backdrop-filter', 'url(#shzu-nav-base)')) { return; }
  var surface = bar.querySelector('.tabbar-surface');
  var lens = bar.querySelector('.tab-indicator');
  if (!surface || !lens) { return; }

  var svgNamespace = 'http://www.w3.org/2000/svg';
  var defs;
  var previousSize = '';
  var scheduled = 0;
  // Kyant Capsule shader: RGB contributions from red, orange, yellow, green, cyan, blue, purple.
  // Preserve shape/center/highlight; reduce edge displacement and color separation together.
  var LENS_STRENGTH = .65;
  var waves = [1, 2 / 3, 1 / 3, 0, -1 / 3, -2 / 3, -1];
  var weights = [[2 / 7, 0, 0], [2 / 7, 1 / 7, 0], [2 / 7, 2 / 7, 0], [0, 2 / 7, 0],
    [0, 2 / 7, 1 / 3], [0, 0, 1 / 3], [1 / 7, 0, 1 / 3]];

  function svg(name, attrs) {
    var result = document.createElementNS(svgNamespace, name);
    Object.keys(attrs).forEach(function (key) { result.setAttribute(key, attrs[key]); });
    return result;
  }

  function raster(w, h, f) {
    var canvas = document.createElement('canvas');
    canvas.width = Math.ceil(w);
    canvas.height = Math.ceil(h);
    var ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) { throw new Error('2D canvas unavailable'); }
    var img = ctx.createImageData(canvas.width, canvas.height);
    f(img.data, canvas.width, canvas.height);
    ctx.putImageData(img, 0, 0);
    return canvas.toDataURL('image/png');
  }

  function capsule(x, y, w, h) {
    var radius = Math.min(w, h) / 2;
    var u = Math.abs(x) - (w / 2 - radius);
    var v = Math.abs(y) - (h / 2 - radius);
    var dx = Math.max(0, u);
    var dy = Math.max(0, v);
    var d = Math.hypot(dx, dy);
    var nx = d ? dx / d : +(u >= v);
    var ny = d ? dy / d : +(v > u);
    return [d - radius + Math.min(0, Math.max(u, v)), (x < 0 ? -1 : 1) * nx, (y < 0 ? -1 : 1) * ny];
  }

  function lut(w, h, thickness, amount, wave, rimResponse) {
    // CSS-pixel LUTs are produced only on a size change, never in the drag loop.
    return raster(w, h, function (data, cols, rows) {
      var scale = amount * (wave ? 4 : 2);
      for (var y = 0; y < rows; y++) {
        var py = ((y + .5) / rows - .5) * h;
        for (var x = 0; x < cols; x++) {
          var px = ((x + .5) / cols - .5) * w;
          var edge = capsule(px, py, w, h);
          var t = Math.max(0, Math.min(1, 1 + edge[0] / thickness));
          // Bring the bend farther into the rim so whole strokes deform as the edge crosses
          // them, rather than only adding a glint. Both endpoints (sharp center and original
          // maximum outer-edge displacement) stay unchanged. The backing glass stays stock.
          var opticalDepth = t + rimResponse * t * (1 - t);
          var inward = -amount * (1 - Math.sqrt(Math.max(0, 1 - opticalDepth * opticalDepth)));
          var chroma = 1 + wave * (4 * px * py / (w * h));
          var i = (y * cols + x) * 4;
          data[i] = 255 * (.5 + inward * edge[1] * chroma / scale);
          data[i + 1] = 255 * (.5 + inward * edge[2] * chroma / scale);
          data[i + 3] = 255;
        }
      }
    });
  }

  function highlight(w, h) {
    // Android's 0.5dp white stroke, 0.25dp soft edge and 45-degree directional response.
    var density = Math.min(3, Math.max(2, global.devicePixelRatio || 1));
    return raster(w * density, h * density, function (data, cols, rows) {
      for (var y = 0; y < rows; y++) {
        for (var x = 0; x < cols; x++) {
          var edge = capsule(((x + .5) / cols - .5) * w, ((y + .5) / rows - .5) * h, w, h);
          if (edge[0] < -1.5 || edge[0] > .5) { continue; }
          var i = (y * cols + x) * 4;
          var coverage = Math.exp(-.5 * Math.pow((edge[0] + .25) / .30, 2));
          data[i] = data[i + 1] = data[i + 2] = 255;
          data[i + 3] = 127.5 * coverage * Math.abs((edge[1] + edge[2]) * Math.SQRT1_2);
        }
      }
    });
  }

  function addFilter(id, w, h, thickness, amount, dispersive, rimResponse) {
    var filter = svg('filter', { id: id, x: 0, y: 0, width: 1, height: 1, 'color-interpolation-filters': 'sRGB' });
    var source = 'SourceGraphic';
    if (!dispersive) {
      filter.appendChild(svg('feColorMatrix', { in: source, type: 'saturate', values: 1.5, result: 'saturated' }));
      filter.appendChild(svg('feGaussianBlur', { in: 'saturated', stdDeviation: 1.5, edgeMode: 'duplicate', result: 'base' }));
      source = 'base';
    }
    var spectra = dispersive ? waves : [0];
    spectra.forEach(function (wave, index) {
      var image = 'map' + index;
      var sample = 'sample' + index;
      filter.appendChild(svg('feImage', { href: lut(w, h, thickness, amount, wave, rimResponse), x: 0, y: 0, width: w,
        height: h, preserveAspectRatio: 'none', result: image }));
      filter.appendChild(svg('feDisplacementMap', { in: source, in2: image, scale: amount * (wave ? 4 : 2),
        xChannelSelector: 'R', yChannelSelector: 'G', result: sample }));
      if (dispersive) {
        var weight = weights[index];
        filter.appendChild(svg('feColorMatrix', { in: sample, type: 'matrix', values:
          weight[0] + ' 0 0 0 0  0 ' + weight[1] + ' 0 0 0  0 0 ' + weight[2] + ' 0 0  0 0 0 1 0',
          result: 'wave' + index }));
      }
    });
    // Pixels behind the glass come from the opaque page. Add the weighted wavelengths in sRGB.
    if (dispersive) {
      for (var i = 1; i < waves.length; i++) {
        filter.appendChild(svg('feComposite', { in: i === 1 ? 'wave0' : 'sum' + (i - 1), in2: 'wave' + i,
          operator: 'arithmetic', k2: 1, k3: 1, result: 'sum' + i }));
      }
    }
    defs.appendChild(filter);
  }

  function update() {
    scheduled = 0;
    var w = surface.getBoundingClientRect().width;
    // Offset layout reports lens dimensions without the native uniform press scale.
    var pad = parseFloat(global.getComputedStyle(bar).paddingLeft) || 4;
    var slots = bar.querySelectorAll('.tab:not([hidden])').length;
    var lw = (w - pad * 2) / slots;
    var h = surface.offsetHeight;
    var lh = lens.offsetHeight;
    var key = [w, h, lw, lh].join('/');
    if (w <= 0 || h <= 0 || lw <= 0 || !Number.isFinite(lw) || lh <= 0 || key === previousSize) { return; }
    previousSize = key;
    try {
      if (!defs) {
        var holder = svg('svg', { width: 0, height: 0, 'aria-hidden': 'true' });
        holder.classList.add('nav-glass-definitions');
        holder.style.cssText = 'position:absolute;overflow:hidden;pointer-events:none';
        defs = svg('defs', {});
        holder.appendChild(defs);
        document.body.appendChild(holder);
      }
      while (defs.firstChild) { defs.removeChild(defs.firstChild); }
      addFilter('shzu-nav-base', w, h, 12, 8, false, 0);
      addFilter('shzu-nav-lens', lw, lh, 10, 9 * LENS_STRENGTH, true, .55);
      addFilter('shzu-nav-press', lw, lh, 15, 15 * LENS_STRENGTH, true, .80);
      bar.style.setProperty('--nav-base-filter', 'url(#shzu-nav-base)');
      bar.style.setProperty('--nav-lens-filter', 'url(#shzu-nav-lens)');
      bar.style.setProperty('--nav-pressed-filter', 'url(#shzu-nav-press)');
      bar.style.setProperty('--nav-slot-width', lw + 'px');
      var mask = '<svg xmlns="' + svgNamespace + '" viewBox="0 0 ' + lw + ' ' + lh + '" preserveAspectRatio="none">' +
        '<rect width="100%" height="100%" rx="' + Math.min(lw, lh) / 2 + '" fill="white"/></svg>';
      bar.style.setProperty('--nav-lens-mask', 'url("data:image/svg+xml,' + encodeURIComponent(mask) + '")');
      surface.style.setProperty('--nav-highlight', 'url(' + highlight(w, h) + ')');
      lens.style.setProperty('--nav-highlight', 'url(' + highlight(lw, lh) + ')');
      bar.setAttribute('data-glass-highlight', '');
      bar.setAttribute('data-glass-svg', '');
    } catch (error) {
      bar.removeAttribute('data-glass-svg');
      bar.removeAttribute('data-glass-highlight');
    }
  }

  function schedule() {
    if (!scheduled) { scheduled = global.requestAnimationFrame(update); }
  }

  if (typeof global.ResizeObserver === 'function') { new global.ResizeObserver(schedule).observe(bar); }
  global.addEventListener('resize', schedule, { passive: true });
  schedule();
})(window);
