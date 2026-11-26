/* PINNACLE visual effects — purely decorative, never touches data or app logic.
   1) Animated molecular background on a fixed <canvas>: rotating 3D ball-and-stick
      compounds, protein alpha-helices, aromatic rings and drifting particles with parallax.
   2) Scroll-reveal, page transitions, count-up numbers and hero parallax. */
(function () {
  "use strict";
  var reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ================================================================ background */
  var canvas = document.getElementById("bg-canvas");
  var ctx = canvas && canvas.getContext ? canvas.getContext("2d") : null;

  // vivid "element" palette (stylised, not CPK): [base, dark]
  var PAL = {
    C: ["#5B6CFF", "#2B37B8"], // blue / indigo
    N: ["#22D3EE", "#0E7490"], // cyan
    O: ["#FF4FA0", "#B0186A"], // pink
    S: ["#34D399", "#047857"], // green
    P: ["#A78BFA", "#6D28D9"], // violet
    H: ["#E8EBFF", "#A9B1DD"]  // pale
  };
  var RAD = { C: 1, N: 0.95, O: 0.95, S: 1.15, P: 1.1, H: 0.55 };
  var sprites = {};

  function hexA(hex, a) {
    var n = parseInt(hex.slice(1), 16);
    return "rgba(" + (n >> 16 & 255) + "," + (n >> 8 & 255) + "," + (n & 255) + "," + a + ")";
  }
  // pre-rendered glossy sphere per element (drawImage is far cheaper than per-frame gradients)
  function makeSprite(el) {
    var s = 96, c = document.createElement("canvas"); c.width = c.height = s;
    var g = c.getContext("2d"), col = PAL[el];
    var grd = g.createRadialGradient(s * 0.36, s * 0.32, s * 0.03, s * 0.5, s * 0.5, s * 0.5);
    grd.addColorStop(0, "#FFFFFF"); grd.addColorStop(0.18, hexA(col[0], 0.95));
    grd.addColorStop(0.7, col[0]); grd.addColorStop(1, col[1]);
    g.fillStyle = grd; g.beginPath(); g.arc(s / 2, s / 2, s / 2 - 1, 0, Math.PI * 2); g.fill();
    // rim light
    var rim = g.createRadialGradient(s * 0.62, s * 0.7, s * 0.2, s * 0.5, s * 0.5, s * 0.5);
    rim.addColorStop(0.75, "rgba(255,255,255,0)"); rim.addColorStop(1, "rgba(255,255,255,.35)");
    g.fillStyle = rim; g.beginPath(); g.arc(s / 2, s / 2, s / 2 - 1, 0, Math.PI * 2); g.fill();
    return c;
  }
  function sprite(el) { return sprites[el] || (sprites[el] = makeSprite(el)); }
  var glow = null;
  function glowSprite() {
    if (glow) return glow;
    var s = 64, c = document.createElement("canvas"); c.width = c.height = s;
    var g = c.getContext("2d"), grd = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    grd.addColorStop(0, "rgba(255,255,255,1)"); grd.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grd; g.fillRect(0, 0, s, s); return (glow = c);
  }

  /* ---------- molecule builders (3D coordinates in Å-ish units) */
  function mol() { return { atoms: [], bonds: [] }; }
  function add(m, el, x, y, z) { m.atoms.push({ el: el, x: x, y: y, z: z }); return m.atoms.length - 1; }
  function bond(m, a, b, order) { m.bonds.push([a, b, order || 1]); }
  function ring(m, n, r, cx, cy, els, pucker) {
    var ids = [];
    for (var i = 0; i < n; i++) {
      var a = i / n * Math.PI * 2;
      ids.push(add(m, els[i % els.length], cx + Math.cos(a) * r, cy + Math.sin(a) * r, (pucker || 0) * (i % 2 ? 1 : -1)));
    }
    for (i = 0; i < n; i++) bond(m, ids[i], ids[(i + 1) % n], i % 2 ? 2 : 1);
    return ids;
  }
  function substituent(m, from, el, len, withH) {
    var a = m.atoms[from], d = Math.hypot(a.x, a.y) || 1;
    var id = add(m, el, a.x + a.x / d * len, a.y + a.y / d * len, a.z + (Math.random() - 0.5) * 0.6);
    bond(m, from, id);
    if (withH) { var b = m.atoms[id]; var h = add(m, "H", b.x + a.x / d * 0.9, b.y + a.y / d * 0.9 + 0.5, b.z + 0.4); bond(m, id, h); }
    return id;
  }
  function center(m) {
    var cx = 0, cy = 0, cz = 0, n = m.atoms.length;
    m.atoms.forEach(function (a) { cx += a.x; cy += a.y; cz += a.z; });
    cx /= n; cy /= n; cz /= n;
    var r = 0;
    m.atoms.forEach(function (a) { a.x -= cx; a.y -= cy; a.z -= cz; r = Math.max(r, Math.hypot(a.x, a.y, a.z)); });
    m.radius = r + 1; return m;
  }
  // phenol / aniline-like aromatic ring with substituents
  function aromatic() {
    var m = mol(), r = ring(m, 6, 1.4, 0, 0, ["C"]);
    substituent(m, r[0], Math.random() < 0.5 ? "O" : "N", 1.4, true);
    var c = substituent(m, r[3], "C", 1.5);
    var o1 = add(m, "O", m.atoms[c].x - 0.8, m.atoms[c].y + 1.1, 0.3), o2 = add(m, "O", m.atoms[c].x - 0.8, m.atoms[c].y - 1.1, -0.3);
    bond(m, c, o1, 2); bond(m, c, o2);
    [1, 2, 4, 5].forEach(function (i) { substituent(m, r[i], "H", 1.0); });
    return center(m);
  }
  // purine-like fused 6+5 ring (caffeine/adenine family)
  function purine() {
    var m = mol(), six = ring(m, 6, 1.4, 0, 0, ["N", "C", "N", "C", "C", "C"]);
    var a = m.atoms[six[4]], b = m.atoms[six[5]];
    var n7 = add(m, "N", a.x + 1.25, a.y - 0.75, 0.1), c8 = add(m, "C", (a.x + b.x) / 2 + 2.1, (a.y + b.y) / 2, 0), n9 = add(m, "N", b.x + 1.25, b.y + 0.75, -0.1);
    bond(m, six[4], n7); bond(m, n7, c8, 2); bond(m, c8, n9); bond(m, n9, six[5]);
    substituent(m, six[1], "O", 1.25); substituent(m, six[3], "O", 1.25);
    var me = add(m, "C", m.atoms[n9].x + 0.9, m.atoms[n9].y + 1.2, 0.2); bond(m, n9, me);
    substituent(m, six[0], "C", 1.45); substituent(m, six[2], "C", 1.45);
    return center(m);
  }
  // short peptide-like zig-zag chain with side groups
  function chain() {
    var m = mol(), prev = -1, n = 7 + (Math.random() * 4 | 0), els = ["N", "C", "C"];
    for (var i = 0; i < n; i++) {
      var el = els[i % 3], id = add(m, el, i * 1.25 - n * 0.6, (i % 2 ? 0.75 : -0.75), Math.sin(i * 0.9) * 0.9);
      if (prev >= 0) bond(m, prev, id);
      if (i % 3 === 2) { var o = add(m, "O", m.atoms[id].x, m.atoms[id].y + (i % 2 ? 1.3 : -1.3), m.atoms[id].z + 0.3); bond(m, id, o, 2); }
      if (i % 3 === 1) { var s = add(m, i % 2 ? "S" : "C", m.atoms[id].x + 0.3, m.atoms[id].y + (i % 2 ? 1.4 : -1.4), m.atoms[id].z - 0.8); bond(m, id, s); }
      prev = id;
    }
    return center(m);
  }
  // phosphate / sulfate tetrahedron
  function tetra() {
    var m = mol(), c = add(m, Math.random() < 0.5 ? "P" : "S", 0, 0, 0);
    [[1, 1, 1], [-1, -1, 1], [-1, 1, -1], [1, -1, -1]].forEach(function (v, i) {
      var o = add(m, "O", v[0] * 0.9, v[1] * 0.9, v[2] * 0.9); bond(m, c, o, i ? 1 : 2);
      if (i > 1) { var h = add(m, "H", v[0] * 1.55, v[1] * 1.55, v[2] * 1.3); bond(m, o, h); }
    });
    return center(m);
  }
  var BUILDERS = [aromatic, purine, chain, tetra, aromatic, purine];

  // protein alpha-helix: C-alpha trace (3.6 residues/turn, 1.5 Å rise) rendered as a gradient tube
  function helix(n) { // n residues, sampled 5x per residue so the coil is a smooth spiral
    var pts = [], i, SUB = 5, total = n * SUB;
    for (i = 0; i < total; i++) {
      var t = (i / SUB) * 100 * Math.PI / 180;
      pts.push({ x: Math.cos(t) * 2.3, y: (i / SUB) * 1.5 - n * 0.75, z: Math.sin(t) * 2.3, side: i % (SUB * 3) === 0 });
    }
    return { pts: pts, radius: n * 0.78 + 3 };
  }
  var HELIX_COLS = [[6, 182, 212], [59, 75, 219], [139, 92, 246], [214, 51, 138], [16, 185, 129]];
  function helixColor(f, a) {
    var x = f * (HELIX_COLS.length - 1), i = Math.min(HELIX_COLS.length - 2, x | 0), t = x - i, c0 = HELIX_COLS[i], c1 = HELIX_COLS[i + 1];
    return "rgba(" + (c0[0] + (c1[0] - c0[0]) * t | 0) + "," + (c0[1] + (c1[1] - c0[1]) * t | 0) + "," + (c0[2] + (c1[2] - c0[2]) * t | 0) + "," + a + ")";
  }

  /* ---------- scene */
  var W = 0, H = 0, DPR = 1, objs = [], parts = [], mouse = { x: 0, y: 0, tx: 0, ty: 0 }, scrollY = 0, last = 0, running = false;

  function rand(a, b) { return a + Math.random() * (b - a); }
  function build() {
    objs = []; parts = [];
    var small = W < 700, area = W * H;
    var nMol = small ? 6 : Math.min(14, Math.round(area / 120000) + 5), nHelix = small ? 2 : 3, nPart = small ? 28 : Math.min(70, Math.round(area / 22000));
    var i;
    for (i = 0; i < nMol; i++) {
      var m = BUILDERS[i % BUILDERS.length](), depth = rand(0.35, 1);
      objs.push({ kind: "mol", m: m, depth: depth, x: rand(0, W), y: rand(0, H), scale: rand(9, 16) * (0.55 + depth * 0.6),
        ax: rand(0, 6), ay: rand(0, 6), az: rand(0, 6), vx: rand(-0.25, 0.25), vy: rand(-0.3, 0.3), vz: rand(-0.12, 0.12),
        dx: rand(-6, 6), dy: rand(-10, -3), alpha: 0.16 + depth * 0.26 });
    }
    for (i = 0; i < nHelix; i++) {
      var d = rand(0.3, 0.75);
      objs.push({ kind: "helix", h: helix(small ? 18 : 22 + (i * 4)), depth: d, x: (i + 0.5) / nHelix * W + rand(-80, 80), y: rand(0, H), scale: rand(8, 12) * (0.6 + d * 0.6),
        ax: rand(0, 6), ay: rand(0, 6), az: rand(-0.6, 0.6), vx: rand(-0.06, 0.06), vy: rand(0.12, 0.25) * (Math.random() < 0.5 ? -1 : 1), vz: 0,
        dx: rand(-3, 3), dy: rand(-6, -2), alpha: 0.14 + d * 0.2, off: rand(0, 1) });
    }
    objs.sort(function (a, b) { return a.depth - b.depth; }); // far first
    var pc = ["#06B6D4", "#3B4BDB", "#8B5CF6", "#D6338A", "#10B981"];
    for (i = 0; i < nPart; i++) {
      var pd = rand(0.2, 1);
      parts.push({ x: rand(0, W), y: rand(0, H), r: rand(1, 3.2) * (0.5 + pd), depth: pd, col: pc[i % pc.length], vx: rand(-8, 8), vy: rand(-14, -3), ph: rand(0, 6.28), a: rand(0.2, 0.5) });
    }
  }
  function resize() {
    if (!canvas) return;
    DPR = Math.min(window.devicePixelRatio || 1, 1.75);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    build();
  }

  function rotate(p, cx, sx, cy, sy, cz, sz) {
    var x = p.x, y = p.y, z = p.z, t;
    t = y * cx - z * sx; z = y * sx + z * cx; y = t;   // around X
    t = x * cy + z * sy; z = -x * sy + z * cy; x = t;  // around Y
    t = x * cz - y * sz; y = x * sz + y * cz; x = t;   // around Z
    return { x: x, y: y, z: z };
  }
  var FOV = 26;
  function wrap(o, pad) {
    if (o.y < -pad) o.y = H + pad; else if (o.y > H + pad) o.y = -pad;
    if (o.x < -pad) o.x = W + pad; else if (o.x > W + pad) o.x = -pad;
  }
  function screenPos(o) { // parallax: nearer objects move more with mouse/scroll
    var px = o.x + mouse.x * 26 * o.depth, py = o.y + mouse.y * 18 * o.depth - scrollY * 0.12 * o.depth;
    py = ((py % (H + 400)) + H + 400) % (H + 400) - 200;
    return { x: px, y: py };
  }

  function drawMol(o) {
    var m = o.m, cx = Math.cos(o.ax), sx = Math.sin(o.ax), cy = Math.cos(o.ay), sy = Math.sin(o.ay), cz = Math.cos(o.az), sz = Math.sin(o.az);
    var sp = screenPos(o), P = new Array(m.atoms.length), i;
    for (i = 0; i < m.atoms.length; i++) {
      var r = rotate(m.atoms[i], cx, sx, cy, sy, cz, sz), f = FOV / (FOV + r.z);
      P[i] = { x: sp.x + r.x * o.scale * f, y: sp.y + r.y * o.scale * f, z: r.z, f: f, el: m.atoms[i].el, i: i };
    }
    ctx.globalAlpha = o.alpha;
    ctx.lineCap = "round";
    for (i = 0; i < m.bonds.length; i++) {
      var b = m.bonds[i], A = P[b[0]], B = P[b[1]];
      var lw = o.scale * 0.2 * (A.f + B.f) / 2;
      var g = ctx.createLinearGradient(A.x, A.y, B.x, B.y);
      g.addColorStop(0, PAL[A.el][0]); g.addColorStop(1, PAL[B.el][0]);
      ctx.strokeStyle = g;
      if (b[2] === 2) {
        var dx = B.y - A.y, dy = A.x - B.x, L = Math.hypot(dx, dy) || 1, k = lw * 0.75 / L;
        ctx.lineWidth = lw * 0.6;
        ctx.beginPath(); ctx.moveTo(A.x + dx * k, A.y + dy * k); ctx.lineTo(B.x + dx * k, B.y + dy * k);
        ctx.moveTo(A.x - dx * k, A.y - dy * k); ctx.lineTo(B.x - dx * k, B.y - dy * k); ctx.stroke();
      } else { ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(A.x, A.y); ctx.lineTo(B.x, B.y); ctx.stroke(); }
    }
    P.sort(function (a, b) { return b.z - a.z; }); // far atoms first
    for (i = 0; i < P.length; i++) {
      var p = P[i], rr = o.scale * 0.62 * RAD[p.el] * p.f;
      ctx.drawImage(sprite(p.el), p.x - rr, p.y - rr, rr * 2, rr * 2);
    }
    ctx.globalAlpha = 1;
  }

  function drawHelix(o) {
    var pts = o.h.pts, n = pts.length, cx = Math.cos(o.ax), sx = Math.sin(o.ax), cy = Math.cos(o.ay), sy = Math.sin(o.ay), cz = Math.cos(o.az), sz = Math.sin(o.az);
    var sp = screenPos(o), P = [], i;
    for (i = 0; i < n; i++) {
      var r = rotate(pts[i], cx, sx, cy, sy, cz, sz), f = FOV * 1.6 / (FOV * 1.6 + r.z);
      P.push({ x: sp.x + r.x * o.scale * f, y: sp.y + r.y * o.scale * f, z: r.z, f: f, side: pts[i].side, k: i / (n - 1) });
    }
    // segments sorted back-to-front so the ribbon overlaps itself correctly
    var segs = [];
    for (i = 0; i < n - 1; i++) segs.push({ a: P[i], b: P[i + 1], z: (P[i].z + P[i + 1].z) / 2, k: (P[i].k + P[i + 1].k) / 2 });
    segs.sort(function (a, b) { return b.z - a.z; });
    ctx.lineCap = "round";
    for (i = 0; i < segs.length; i++) {
      var s = segs[i], shade = 0.55 + 0.45 * (1 - (s.z + 2.3) / 4.6), lw = o.scale * 0.9 * (s.a.f + s.b.f) / 2;
      var kk = (s.k + o.off) % 1, mid = { x: (s.a.x + s.b.x) / 2, y: (s.a.y + s.b.y) / 2 };
      ctx.strokeStyle = helixColor(kk, o.alpha * shade);
      ctx.lineWidth = lw;
      ctx.beginPath(); ctx.moveTo(s.a.x, s.a.y); ctx.lineTo(s.b.x, s.b.y); ctx.stroke();
      // specular highlight along the tube
      ctx.strokeStyle = "rgba(255,255,255," + (0.35 * shade * o.alpha * 2) + ")";
      ctx.lineWidth = lw * 0.28;
      ctx.beginPath(); ctx.moveTo(s.a.x - lw * 0.18, s.a.y - lw * 0.18); ctx.lineTo(s.b.x - lw * 0.18, s.b.y - lw * 0.18); ctx.stroke();
    }
    // side-chain beads
    ctx.globalAlpha = o.alpha * 0.9;
    for (i = 0; i < n; i++) if (P[i].side) {
      var p = P[i], rr = o.scale * 0.55 * p.f, el = ["N", "C", "P", "O", "S"][i % 5];
      ctx.drawImage(sprite(el), p.x - rr, p.y - rr, rr * 2, rr * 2);
    }
    ctx.globalAlpha = 1;
  }

  function drawParticles(dt, t) {
    var gs = glowSprite();
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];
      p.x += p.vx * dt * p.depth; p.y += p.vy * dt * p.depth;
      if (p.y < -20) { p.y = H + 20; p.x = rand(0, W); } if (p.x < -20) p.x = W + 20; else if (p.x > W + 20) p.x = -20;
      var x = p.x + mouse.x * 40 * p.depth + Math.sin(t * 0.6 + p.ph) * 6, y = p.y + mouse.y * 30 * p.depth - scrollY * 0.2 * p.depth;
      y = ((y % (H + 40)) + H + 40) % (H + 40) - 20;
      var tw = 0.65 + 0.35 * Math.sin(t * 1.4 + p.ph);
      ctx.globalAlpha = p.a * tw * 0.5;
      ctx.drawImage(gs, x - p.r * 4, y - p.r * 4, p.r * 8, p.r * 8);
      ctx.globalAlpha = p.a * tw;
      ctx.fillStyle = p.col; ctx.beginPath(); ctx.arc(x, y, p.r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawBackdrop(t) { // soft drifting colour washes behind everything
    var blobs = [[0.15, 0.2, "6,182,212"], [0.85, 0.15, "139,92,246"], [0.75, 0.85, "214,51,138"], [0.2, 0.8, "16,185,129"], [0.5, 0.5, "59,75,219"]];
    for (var i = 0; i < blobs.length; i++) {
      var b = blobs[i], x = (b[0] + Math.sin(t * 0.05 + i * 1.7) * 0.06) * W, y = (b[1] + Math.cos(t * 0.04 + i) * 0.06) * H - scrollY * 0.05;
      var r = Math.max(W, H) * 0.42, g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, "rgba(" + b[2] + ",0.075)"); g.addColorStop(1, "rgba(" + b[2] + ",0)");
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    }
  }

  function frame(now) {
    if (!running) return;
    var dt = Math.min(0.05, (now - last) / 1000 || 0); last = now;
    var t = now / 1000;
    mouse.x += (mouse.tx - mouse.x) * 0.04; mouse.y += (mouse.ty - mouse.y) * 0.04;
    ctx.clearRect(0, 0, W, H);
    drawBackdrop(t);
    for (var i = 0; i < objs.length; i++) {
      var o = objs[i];
      o.ax += o.vx * dt; o.ay += o.vy * dt; o.az += o.vz * dt;
      o.x += o.dx * dt; o.y += o.dy * dt; wrap(o, 160);
      if (o.kind === "mol") drawMol(o); else drawHelix(o);
    }
    drawParticles(dt, t);
    requestAnimationFrame(frame);
  }
  function start() { if (!ctx || running || reduced) return; running = true; last = performance.now(); requestAnimationFrame(frame); }
  function stop() { running = false; }

  if (ctx) {
    resize();
    var rt; window.addEventListener("resize", function () { clearTimeout(rt); rt = setTimeout(resize, 150); });
    window.addEventListener("mousemove", function (e) { mouse.tx = e.clientX / W - 0.5; mouse.ty = e.clientY / H - 0.5; }, { passive: true });
    window.addEventListener("scroll", function () { scrollY = window.scrollY || 0; }, { passive: true });
    document.addEventListener("visibilitychange", function () { if (document.hidden) stop(); else start(); });
    if (reduced) { // one static frame
      drawBackdrop(0); objs.forEach(function (o) { if (o.kind === "mol") drawMol(o); else drawHelix(o); }); drawParticles(0, 0);
    } else start();
  }

  /* ================================================================ UI motion */
  var main = document.getElementById("app");
  var REVEAL = ".card,.stat,.step,.stage,.panel,.model-card,.result-hero,figure.plot,.table-wrap,.notice,.section>h2,.section>.label,.props>div,h1.page-title,.lead";

  function countUp(el) {
    if (el.children.length || el.dataset.counted) return;
    var txt = el.textContent, re = /-?\d+(?:\.\d+)?/g, nums = txt.match(re);
    if (!nums) return;
    el.dataset.counted = "1";
    if (reduced) return;
    var parts = txt.split(re), dec = nums.map(function (s) { return (s.split(".")[1] || "").length; }), vals = nums.map(parseFloat), t0 = performance.now(), D = 1300;
    (function step(now) {
      var k = Math.min(1, (now - t0) / D), e = 1 - Math.pow(1 - k, 3), out = parts[0];
      for (var i = 0; i < vals.length; i++) out += (vals[i] * e).toFixed(dec[i]) + parts[i + 1];
      el.textContent = k < 1 ? out : txt;
      if (k < 1) requestAnimationFrame(step);
    })(t0);
  }

  var io = ("IntersectionObserver" in window) ? new IntersectionObserver(function (entries) {
    entries.forEach(function (en) {
      if (!en.isIntersecting) return;
      var el = en.target; el.classList.add("in"); io.unobserve(el);
      el.querySelectorAll && el.querySelectorAll(".stat-n,.big").forEach(countUp);
      if (el.matches(".stat-n,.big")) countUp(el);
    });
  }, { threshold: 0.12, rootMargin: "0px 0px -40px 0px" }) : null;

  function scan(root) {
    if (!root || !root.querySelectorAll) return;
    var groups = new Map();
    root.querySelectorAll(REVEAL).forEach(function (el) {
      if (el.classList.contains("reveal") || el.closest(".hero-text")) return;
      if (!io || reduced) { el.querySelectorAll(".stat-n,.big").forEach(countUp); return; }
      var p = el.parentNode, n = groups.get(p) || 0; groups.set(p, n + 1);
      el.style.transitionDelay = Math.min(n, 6) * 70 + "ms";
      el.classList.add("reveal"); io.observe(el);
      // clear the stagger delay once revealed so hover effects respond instantly
      el.addEventListener("transitionend", function clr() { el.style.transitionDelay = ""; el.removeEventListener("transitionend", clr); });
    });
  }

  var pending = false;
  if (main && "MutationObserver" in window) {
    new MutationObserver(function (muts) {
      var pageChange = muts.some(function (m) { return m.target === main; });
      if (pageChange && !reduced) { main.classList.remove("page-enter"); void main.offsetWidth; main.classList.add("page-enter"); }
      if (pending) return; pending = true;
      requestAnimationFrame(function () { pending = false; scan(main); bindHero(); });
    }).observe(main, { childList: true, subtree: true });
  }

  // hero illustration follows the mouse a little
  var heroBound = null;
  function bindHero() {
    var art = document.querySelector(".hero-art");
    if (!art || art === heroBound || reduced) return;
    heroBound = art;
  }
  window.addEventListener("mousemove", function (e) {
    if (!heroBound || !document.body.contains(heroBound)) return;
    var x = e.clientX / window.innerWidth - 0.5, y = e.clientY / window.innerHeight - 0.5;
    heroBound.style.transform = "perspective(900px) rotateY(" + (x * 10).toFixed(2) + "deg) rotateX(" + (-y * 10).toFixed(2) + "deg) translate(" + (x * 12).toFixed(1) + "px," + (y * 12).toFixed(1) + "px)";
  }, { passive: true });
})();
