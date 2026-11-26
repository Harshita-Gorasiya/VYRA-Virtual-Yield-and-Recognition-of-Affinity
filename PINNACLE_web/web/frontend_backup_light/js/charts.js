/* Tiny dependency-free SVG chart helpers (work offline). Every function returns an SVG string. */
(function (root) {
  "use strict";
  var COLORS = ["#3B4BDB", "#D6338A", "#06B6D4", "#10B981", "#8B5CF6", "#F59E0B"];
  var TXT = "#5B6180", GRID = "#E3E7F3";

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function nice(v) { return Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2); }
  function finite(v) { return typeof v === "number" && isFinite(v); }
  function wrap(w, h, inner, label) {
    return '<svg class="chart" viewBox="0 0 ' + w + " " + h + '" role="img" aria-label="' + esc(label || "chart") + '" xmlns="http://www.w3.org/2000/svg">' + inner + "</svg>";
  }
  function shorten(s, n) { s = String(s); return s.length > n ? s.slice(0, n - 1) + "…" : s; }

  /* horizontal bars with optional +- whiskers: items [{label, value, err}] */
  function hbarsSVG(items, opts) {
    opts = opts || {};
    items = (items || []).filter(function (d) { return finite(d.value); });
    if (!items.length) return '<p class="muted">No data available.</p>';
    var W = 640, rowH = 34, left = 250, right = 70, top = 10, H = top + items.length * rowH + 28;
    var max = Math.max.apply(null, items.map(function (d) { return d.value + (finite(d.err) ? d.err : 0); }));
    max = opts.max || max * 1.08; if (!(max > 0)) max = 1;
    var sx = function (v) { return left + (W - left - right) * v / max; }, g = "";
    for (var i = 0; i <= 4; i++) {
      var tv = max * i / 4, x = sx(tv);
      g += '<line x1="' + x + '" x2="' + x + '" y1="' + top + '" y2="' + (H - 24) + '" stroke="' + GRID + '"/><text x="' + x + '" y="' + (H - 8) + '" fill="' + TXT + '" font-size="11" text-anchor="middle">' + nice(tv) + "</text>";
    }
    items.forEach(function (d, k) {
      var y = top + k * rowH, col = d.color || COLORS[k % COLORS.length];
      g += '<text x="' + (left - 10) + '" y="' + (y + 21) + '" fill="#141831" font-size="12" text-anchor="end">' + esc(shorten(d.label, 38)) + "</text>";
      g += '<rect x="' + left + '" y="' + (y + 6) + '" width="' + Math.max(1, sx(d.value) - left) + '" height="20" rx="4" fill="' + col + '" opacity="0.9"/>';
      if (finite(d.err)) {
        var a = sx(Math.max(0, d.value - d.err)), b = sx(d.value + d.err), cy = y + 16;
        g += '<line x1="' + a + '" x2="' + b + '" y1="' + cy + '" y2="' + cy + '" stroke="#141831" stroke-width="2"/><line x1="' + a + '" x2="' + a + '" y1="' + (cy - 5) + '" y2="' + (cy + 5) + '" stroke="#141831" stroke-width="2"/><line x1="' + b + '" x2="' + b + '" y1="' + (cy - 5) + '" y2="' + (cy + 5) + '" stroke="#141831" stroke-width="2"/>';
      }
      g += '<text x="' + (sx(d.value + (finite(d.err) ? d.err : 0)) + 8) + '" y="' + (y + 21) + '" fill="' + TXT + '" font-size="11">' + nice(d.value) + "</text>";
    });
    return wrap(W, H, g, opts.label);
  }

  /* grouped vertical bars: categories [..], series [{name, values[], color}] */
  function groupedBarsSVG(categories, series, opts) {
    opts = opts || {};
    series = (series || []).filter(function (s) { return s.values && s.values.some(finite); });
    if (!categories || !categories.length || !series.length) return '<p class="muted">No data available.</p>';
    var W = 640, H = 300, L = 48, R = 12, T = 28, B = 46;
    var max = 0; series.forEach(function (s) { s.values.forEach(function (v) { if (finite(v)) max = Math.max(max, v); }); });
    max = opts.max || max * 1.12; if (!(max > 0)) max = 1;
    var gw = (W - L - R) / categories.length, bw = Math.min(34, (gw - 14) / series.length), g = "";
    for (var i = 0; i <= 4; i++) {
      var v = max * i / 4, y = T + (H - T - B) * (1 - v / max);
      g += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y + '" y2="' + y + '" stroke="' + GRID + '"/><text x="' + (L - 6) + '" y="' + (y + 4) + '" fill="' + TXT + '" font-size="11" text-anchor="end">' + nice(v) + "</text>";
    }
    categories.forEach(function (c, ci) {
      var gx = L + ci * gw + (gw - bw * series.length) / 2;
      series.forEach(function (s, si) {
        var v = s.values[ci]; if (!finite(v)) return;
        var h = (H - T - B) * Math.max(0, v) / max, x = gx + si * bw, y = H - B - h;
        g += '<rect x="' + x + '" y="' + y + '" width="' + (bw - 2) + '" height="' + h + '" rx="3" fill="' + (s.color || COLORS[si % COLORS.length]) + '" opacity="0.92"><title>' + esc(s.name) + ": " + nice(v) + "</title></rect>";
      });
      g += '<text x="' + (L + ci * gw + gw / 2) + '" y="' + (H - B + 18) + '" fill="' + TXT + '" font-size="11" text-anchor="middle">' + esc(shorten(c, 14)) + "</text>";
    });
    var lx = L; series.forEach(function (s, si) {
      g += '<rect x="' + lx + '" y="6" width="10" height="10" rx="2" fill="' + (s.color || COLORS[si % COLORS.length]) + '"/><text x="' + (lx + 15) + '" y="15" fill="' + TXT + '" font-size="11">' + esc(shorten(s.name, 26)) + "</text>";
      lx += 30 + Math.min(26, s.name.length) * 6.2;
    });
    if (opts.xLabel) g += '<text x="' + (W / 2) + '" y="' + (H - 4) + '" fill="' + TXT + '" font-size="11" text-anchor="middle">' + esc(opts.xLabel) + "</text>";
    return wrap(W, H, g, opts.label);
  }

  /* confidence-interval (forest) plot: rows [{label, est, lo, hi}] */
  function forestSVG(rows, opts) {
    opts = opts || {};
    rows = (rows || []).filter(function (r) { return finite(r.est) && finite(r.lo) && finite(r.hi); });
    if (!rows.length) return '<p class="muted">No data available.</p>';
    var W = 640, rowH = 38, left = 230, right = 30, top = 12, H = top + rows.length * rowH + 32;
    var lo = Math.min.apply(null, rows.map(function (r) { return r.lo; })), hi = Math.max.apply(null, rows.map(function (r) { return r.hi; }));
    var pad = (hi - lo) * 0.08 || 0.1; lo -= pad; hi += pad;
    var sx = function (v) { return left + (W - left - right) * (v - lo) / (hi - lo); }, g = "";
    for (var i = 0; i <= 4; i++) {
      var tv = lo + (hi - lo) * i / 4, x = sx(tv);
      g += '<line x1="' + x + '" x2="' + x + '" y1="' + top + '" y2="' + (H - 24) + '" stroke="' + GRID + '"/><text x="' + x + '" y="' + (H - 8) + '" fill="' + TXT + '" font-size="11" text-anchor="middle">' + nice(tv) + "</text>";
    }
    if (lo < 0 && hi > 0) g += '<line x1="' + sx(0) + '" x2="' + sx(0) + '" y1="' + top + '" y2="' + (H - 24) + '" stroke="#D6338A" stroke-dasharray="4 3"/>';
    rows.forEach(function (r, k) {
      var cy = top + k * rowH + 19, col = r.color || COLORS[k % COLORS.length];
      g += '<text x="' + (left - 10) + '" y="' + (cy + 4) + '" fill="#141831" font-size="12" text-anchor="end">' + esc(shorten(r.label, 36)) + "</text>";
      g += '<line x1="' + sx(r.lo) + '" x2="' + sx(r.hi) + '" y1="' + cy + '" y2="' + cy + '" stroke="' + col + '" stroke-width="3"/><circle cx="' + sx(r.est) + '" cy="' + cy + '" r="5.5" fill="' + col + '" stroke="#fff" stroke-width="1.5"/>';
    });
    return wrap(W, H, g, opts.label);
  }

  /* line chart: series [{name, points:[[x,y],...]}] */
  function linesSVG(series, opts) {
    opts = opts || {};
    series = (series || []).filter(function (s) { return s.points && s.points.length > 1; });
    if (!series.length) return '<p class="muted">No data available.</p>';
    var W = 640, H = 300, L = 52, R = 12, T = 28, B = 42, xs = [], ys = [];
    series.forEach(function (s) { s.points.forEach(function (p) { if (finite(p[0]) && finite(p[1])) { xs.push(p[0]); ys.push(p[1]); } }); });
    var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs), y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys);
    var pad = (y1 - y0) * 0.08 || 0.1; y0 -= pad; y1 += pad;
    var sx = function (v) { return L + (W - L - R) * (v - x0) / ((x1 - x0) || 1); }, sy = function (v) { return T + (H - T - B) * (1 - (v - y0) / (y1 - y0)); }, g = "";
    for (var i = 0; i <= 4; i++) {
      var v = y0 + (y1 - y0) * i / 4, y = sy(v);
      g += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y + '" y2="' + y + '" stroke="' + GRID + '"/><text x="' + (L - 6) + '" y="' + (y + 4) + '" fill="' + TXT + '" font-size="11" text-anchor="end">' + nice(v) + "</text>";
    }
    series.forEach(function (s, si) {
      var d = s.points.filter(function (p) { return finite(p[0]) && finite(p[1]); }).map(function (p, k) { return (k ? "L" : "M") + sx(p[0]).toFixed(1) + " " + sy(p[1]).toFixed(1); }).join(" ");
      g += '<path d="' + d + '" fill="none" stroke="' + (s.color || COLORS[si % COLORS.length]) + '" stroke-width="2.4"/>';
    });
    var lx = L; series.forEach(function (s, si) {
      g += '<rect x="' + lx + '" y="6" width="14" height="4" fill="' + (s.color || COLORS[si % COLORS.length]) + '"/><text x="' + (lx + 19) + '" y="12" fill="' + TXT + '" font-size="11">' + esc(shorten(s.name, 26)) + "</text>";
      lx += 40 + Math.min(26, s.name.length) * 6.2;
    });
    g += '<text x="' + (W / 2) + '" y="' + (H - 6) + '" fill="' + TXT + '" font-size="11" text-anchor="middle">' + esc(opts.xLabel || "") + '</text><text x="12" y="' + (H / 2) + '" fill="' + TXT + '" font-size="11" transform="rotate(-90 12 ' + (H / 2) + ')" text-anchor="middle">' + esc(opts.yLabel || "") + "</text>";
    return wrap(W, H, g, opts.label);
  }

  /* amino-acid composition: comp {A:0.1,...} */
  function compositionSVG(comp) {
    var keys = Object.keys(comp || {}).sort();
    if (!keys.length) return '<p class="muted">No composition available.</p>';
    return groupedBarsSVG(keys, [{ name: "fraction of residues", values: keys.map(function (k) { return comp[k]; }), color: COLORS[0] }], { label: "Amino-acid composition" });
  }

  var api = { COLORS: COLORS, esc: esc, hbarsSVG: hbarsSVG, groupedBarsSVG: groupedBarsSVG, forestSVG: forestSVG, linesSVG: linesSVG, compositionSVG: compositionSVG };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.PCharts = api;
})(typeof window !== "undefined" ? window : globalThis);
