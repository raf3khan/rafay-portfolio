/* Light rings: a long-exposure field of light rings orbiting a glowing chart of particles.
   Drawn in code (no images). new LightRings(canvas, { theme: 'dark'|'light', reduce, cx, cy })
   No dependencies. Pauses when off screen or the tab is hidden. */
(function () {
  'use strict';
  function rnd(s) { return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

  // colour by distance from the centre (0..1): warm core, red band, white band, blue field
  var BANDS = [
    [0.00, [200, 170, 140]], [0.05, [230, 150, 90]], [0.09, [235, 105, 55]], [0.13, [240, 45, 35]],
    [0.20, [225, 30, 40]], [0.24, [225, 222, 220]], [0.30, [210, 218, 240]], [0.34, [90, 140, 255]],
    [0.46, [60, 100, 230]], [0.62, [70, 90, 190]], [1.00, [60, 70, 150]]
  ];
  var BANDS_LIGHT = [
    [0.00, [190, 110, 20]], [0.05, [215, 110, 30]], [0.09, [220, 80, 30]], [0.13, [205, 35, 30]],
    [0.20, [190, 25, 35]], [0.24, [40, 45, 60]], [0.30, [30, 40, 70]], [0.34, [40, 90, 210]],
    [0.46, [35, 75, 190]], [0.62, [50, 70, 160]], [1.00, [80, 90, 150]]
  ];
  function band(t, B) {
    for (var i = 1; i < B.length; i++) if (t <= B[i][0]) {
      var a = B[i - 1], b = B[i], k = (t - a[0]) / (b[0] - a[0]);
      return [0, 1, 2].map(function (j) { return Math.round(a[1][j] + (b[1][j] - a[1][j]) * k); });
    }
    return B[B.length - 1][1];
  }
  var SPARK = [[205, 210, 220], [230, 170, 100], [230, 95, 60], [110, 150, 230], [100, 200, 140]];
  var SPARK_LIGHT = [[30, 35, 50], [200, 110, 20], [205, 50, 35], [40, 90, 210], [20, 150, 80]];

  function LightRings(cv, o) {
    o = o || {};
    this.cv = cv; this.ctx = cv.getContext('2d');
    this.theme = o.theme || 'dark'; this.reduce = !!o.reduce;
    this.ocx = o.cx == null ? 0.68 : o.cx; this.ocy = o.cy == null ? 0.78 : o.cy;
    this.mobile = !!o.mobile;
    this.speed = 1; this.target = 1; this.t = 0; this.last = 0; this.running = false; this.visible = true;
    var self = this;
    this._frame = function (ts) { self.frame(ts); };
    this.resize();
    if (window.ResizeObserver) new ResizeObserver(function () { self.resize(); }).observe(cv);
    else addEventListener('resize', function () { self.resize(); });
    // hover or touch: the rings spin up, like a longer exposure
    cv.addEventListener('pointerenter', function () { self.target = 3.2; self.kick(); });
    cv.addEventListener('pointerleave', function () { self.target = 1; });
    cv.addEventListener('pointerdown', function () { self.target = 3.2; self.kick(); setTimeout(function () { self.target = 1; }, 1600); });
    if (window.IntersectionObserver) new IntersectionObserver(function (e) { self.visible = e[0].isIntersecting; self.kick(); }).observe(cv);
    document.addEventListener('visibilitychange', function () { self.kick(); });
    // the first frame is drawn at once; the motion starts on the visitor's first move, scroll or key
    // (or after a few seconds), so loading the page never competes with the animation
    this.armed = false;
    function arm() { if (self.armed) return; self.armed = true; ['pointermove', 'scroll', 'touchstart', 'keydown'].forEach(function (e) { removeEventListener(e, arm); }); self.kick(); }
    ['pointermove', 'scroll', 'touchstart', 'keydown'].forEach(function (e) { addEventListener(e, arm, { passive: true }); });
    setTimeout(arm, 6000);
  }

  LightRings.prototype.setTheme = function (t) { this.theme = t; if (this.w) { this.build(); this.draw(); } };

  LightRings.prototype.resize = function () {
    var r = this.cv.getBoundingClientRect(), d = Math.min(window.devicePixelRatio || 1, 1.5);
    if (!r.width || !r.height) return;
    this.w = r.width; this.h = r.height; this.dpr = d;
    this.cv.width = Math.round(r.width * d); this.cv.height = Math.round(r.height * d);
    this.build(); this.draw();
  };

  LightRings.prototype.build = function () {
    var w = this.w, h = this.h, R = rnd(11), light = this.theme === 'light';
    this.cx = w * this.ocx; this.cy = h * this.ocy;
    this.rmax = Math.max(w, h) * 1.15; this.tilt = this.mobile ? 0.3 : 0.17;
    var n = this.mobile ? 1500 : 4200, B = light ? BANDS_LIGHT : BANDS, NB = 18;
    // particles grouped into colour buckets (and front/back halves) so each frame is a few strokes
    this.buckets = [];
    for (var b = 0; b < NB; b++) this.buckets.push({ c: band(b / (NB - 1), B), p: [] });
    for (var i = 0; i < n; i++) {
      // more rings close in, a thinning field far out
      var u = R(), t = 0.03 + Math.pow(u, 1.25) * 0.97;
      var r = t * this.rmax, bi = Math.min(NB - 1, Math.round(Math.pow(t, 0.9) * (NB - 1) + (R() - 0.5) * 0.8));
      var om = 0.05 + 0.32 / Math.sqrt(t * 14 + 0.2);            // inner rings turn faster
      var len = Math.min(2.4, (this.mobile ? 60 : 110) / r * (0.5 + R() * 1.8));
      if (t > 0.6 && R() < 0.55) len = 0.012;                      // outer field: dots
      this.buckets[Math.max(0, Math.min(NB - 1, bi))].p.push({ r: r, a: R() * 6.283, om: om * (0.85 + R() * 0.3), len: len, w: t < 0.32 ? (R() < 0.3 ? 2 : 1) : (R() < 0.12 ? 2 : 1) });
    }
    this.halos = [];
    for (i = 0; i < (this.mobile ? 35 : 60); i++) { var ht0 = 0.035 + Math.pow(R(), 1.3) * 0.8; this.halos.push({ r: ht0 * this.rmax, c: band(ht0, B) }); }
    // the centrepiece: a tree of sparks, grown from a seeded branching pattern
    var S = light ? SPARK_LIGHT : SPARK, sc = Math.min(w, h * 1.7) * (this.mobile ? 0.85 : 0.62), base = this.cy;
    this.sparks = [];
    var self = this;
    function sp(x, y, size, ci, f) { self.sparks.push({ x: x, y: y, s: size, c: S[ci], ph: R() * 6.283, f: f || 0.5 + R() * 2 }); }
    function branch(x, y, ang, len, depth) {
      var x2 = x + Math.cos(ang) * len, y2 = y - Math.sin(ang) * len * 0.95;
      var m = Math.max(4, Math.round(len / 1.6 * (depth < 2 ? 3.2 : 1.2)));
      for (var k = 0; k < m; k++) {
        var q = R(), jit = (depth === 0 ? 0.045 : depth === 1 ? 0.025 : 0.012) * sc;
        sp(x + (x2 - x) * q + (R() - 0.5) * jit, y + (y2 - y) * q + (R() - 0.5) * jit * 0.6, 0.7 + R() * 1.2, R() < 0.6 ? 0 : (R() < 0.5 ? 3 : 4));
      }
      // inner foliage along the upper limbs fills the crown
      if (depth >= 2) for (k = 0; k < (depth === 2 ? 40 : 9) * (self.mobile ? 0.7 : 1); k++) { var r0 = sc * (depth === 2 ? 0.1 : 0.05) * Math.sqrt(R()), t0 = R() * 6.283; sp(x2 + Math.cos(t0) * r0 * 1.5, y2 + Math.sin(t0) * r0 * 0.8, 0.6 + R() * 1.5, Math.floor(R() * 5));
      }
      if (depth >= (self.mobile ? 5 : 6) || len < sc * 0.02) {
        // a puff of leaves at each tip: warm, white, blue and a little green
        var n = self.mobile ? 28 : 38, rad = sc * 0.05;
        for (k = 0; k < n; k++) {
          var r = rad * Math.sqrt(R()), th = R() * 6.283;
          sp(x2 + Math.cos(th) * r * 1.4, y2 + Math.sin(th) * r * 0.75, 0.6 + R() * 1.8, Math.floor(R() * 5));
        }
        return;
      }
      var kids = depth < 1 ? 3 : 2 + (R() < 0.45 ? 1 : 0);
      for (var c = 0; c < kids; c++) {
        var spread = (depth === 0 ? 1.15 : 0.95) * ((c + 0.5) / kids - 0.5) * 2;
        // branches lean outward, so the crown spreads wide like an oak
        var na = ang + spread * 0.7 + (R() - 0.5) * 0.3, lean = (na - Math.PI / 2) * 0.2;
        na = Math.max(0.06 * Math.PI, Math.min(0.94 * Math.PI, na + lean));
        branch(x2, y2, na, len * (0.68 + R() * 0.16), depth + 1);
      }
    }
    branch(this.cx, base, Math.PI / 2, sc * 0.17, 0);
    // drifting motes above the crown
    for (var k2 = 0; k2 < (this.mobile ? 50 : 110); k2++) this.sparks.push({ x: this.cx + (R() - 0.5) * sc * 0.9, y: base - sc * (0.35 + R() * 0.35), s: 0.5 + R(), c: S[Math.floor(R() * 5)], ph: R() * 6.283, f: 0.4 + R() * 1.4, up: 4 + R() * 10 });
    // faint stars
    this.stars = [];
    for (i = 0; i < (this.mobile ? 60 : 140); i++) this.stars.push({ x: R() * w, y: R() * this.cy * 0.95, s: 0.4 + R() * 0.9, ph: R() * 6.283 });
    this.bake();
  };

  // the still parts (stars, tree) are drawn once into offscreen canvases; the tree twinkles by
  // cross-fading three copies whose sparks carry different phases
  LightRings.prototype.bake = function () {
    var light = this.theme === 'light', d = this.dpr, w = this.w, h = this.h, i, p;
    function off(cw, ch) { var c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(cw * d)); c.height = Math.max(1, Math.ceil(ch * d)); var x = c.getContext('2d'); x.scale(d, d); return [c, x]; }
    var st = off(w, h);
    for (i = 0; i < this.stars.length; i++) {
      p = this.stars[i]; st[1].fillStyle = light ? 'rgba(40,45,60,' + (0.1 + 0.2 * (0.5 + 0.5 * Math.sin(p.ph))).toFixed(2) + ')' : 'rgba(220,230,255,' + (0.15 + 0.3 * (0.5 + 0.5 * Math.sin(p.ph))).toFixed(2) + ')';
      st[1].fillRect(p.x, p.y, p.s, p.s);
    }
    this.starLayer = st[0];
    var x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, still = [], motes = [];
    for (i = 0; i < this.sparks.length; i++) {
      p = this.sparks[i];
      if (p.up) { p.css = 'rgb(' + p.c[0] + ',' + p.c[1] + ',' + p.c[2] + ')'; motes.push(p); continue; }
      still.push(p); x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x + p.s); y1 = Math.max(y1, p.y + p.s);
    }
    this.motes = motes; this.tree = [];
    var k = light ? 1 : 0.7;
    for (var L = 0; L < 3; L++) {
      var o = off(x1 - x0 + 2, y1 - y0 + 2); o[1].translate(-x0 + 1, -y0 + 1);
      for (i = L; i < still.length; i += 3) {
        p = still[i]; o[1].fillStyle = 'rgba(' + p.c[0] + ',' + p.c[1] + ',' + p.c[2] + ',' + (k * (0.55 + 0.45 * Math.sin(p.ph))).toFixed(2) + ')';
        o[1].fillRect(p.x, p.y, p.s, p.s);
      }
      this.tree.push(o[0]);
    }
    this.treeBox = [x0 - 1, y0 - 1, x1 - x0 + 2, y1 - y0 + 2];
  };

  LightRings.prototype.rings = function (front) {
    var ctx = this.ctx, cx = this.cx, cy = this.cy, k = this.tilt, light = this.theme === 'light', t = this.t;
    ctx.lineWidth = 0.7;
    for (var hI = 0; hI < this.halos.length; hI++) {
      var H = this.halos[hI], hc = H.c;
      ctx.strokeStyle = 'rgba(' + hc[0] + ',' + hc[1] + ',' + hc[2] + ',' + (front ? 0.22 : 0.1) + ')';
      ctx.beginPath(); ctx.ellipse(cx, cy, H.r, H.r * k, 0, front ? 0 : Math.PI, front ? Math.PI : 6.2832); ctx.stroke();
    }
    for (var b = 0; b < this.buckets.length; b++) {
      var B = this.buckets[b], c = B.c, dim = b < 6 ? 0.2 + b * 0.12 : 1;
      // the near half of each ring is brighter, the far half recedes
      ctx.strokeStyle = 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + ((front ? (light ? 0.75 : 0.85) : (light ? 0.35 : 0.42)) * dim).toFixed(3) + ')';
      for (var pass = 0; pass < 2; pass++) {
        ctx.lineWidth = pass ? 1.7 : 0.8; ctx.beginPath();
        for (var i = 0; i < B.p.length; i++) {
          var p = B.p[i];
          if ((p.w > 1.5) !== !!pass) continue;
          var a1 = (p.a + p.om * t) % 6.2832, a0 = a1 - p.len;
          // angles 0..PI are the near half (below the centre)
          var mid = (a0 + a1) / 2, isFront = Math.sin(mid) > 0;
          if (isFront !== front) continue;
          ctx.moveTo(cx + p.r * Math.cos(a0), cy + p.r * k * Math.sin(a0));
          ctx.ellipse(cx, cy, p.r, p.r * k, 0, a0, a1);
        }
        ctx.stroke();
      }
    }
  };

  LightRings.prototype.draw = function () {
    var ctx = this.ctx, w = this.w, h = this.h, light = this.theme === 'light', t = this.t;
    if (!w) return;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.globalCompositeOperation = light ? 'source-over' : 'lighter';
    ctx.lineCap = 'round';
    ctx.globalAlpha = light ? 1 : 0.85 + 0.15 * Math.sin(t * 0.7);
    ctx.drawImage(this.starLayer, 0, 0, w, h);
    ctx.globalAlpha = 1;
    this.rings(false);
    // glow under the chart
    var g = ctx.createRadialGradient(this.cx, this.cy, 0, this.cx, this.cy, this.rmax * 0.12);
    g.addColorStop(0, light ? 'rgba(255,170,80,0.18)' : 'rgba(255,190,130,0.22)'); g.addColorStop(0.5, light ? 'rgba(255,150,70,0.08)' : 'rgba(255,150,80,0.1)'); g.addColorStop(1, 'rgba(255,120,60,0)');
    ctx.fillStyle = g; ctx.save(); ctx.translate(this.cx, this.cy); ctx.scale(1, this.tilt * 1.6); ctx.translate(-this.cx, -this.cy);
    ctx.beginPath(); ctx.arc(this.cx, this.cy, this.rmax * 0.12, 0, 6.2832); ctx.fill(); ctx.restore();
    // the tree: three copies cross-fade so the sparks twinkle
    var tb = this.treeBox;
    for (var L = 0; L < 3; L++) {
      ctx.globalAlpha = 0.65 + 0.35 * Math.sin(t * 1.1 + L * 2.094);
      ctx.drawImage(this.tree[L], tb[0], tb[1], tb[2], tb[3]);
    }
    // motes drift up above the crown and fade out
    var span = h * 0.12, mk = light ? 1 : 0.55;
    for (var i = 0; i < this.motes.length; i++) {
      var p = this.motes[i], dy = (t * p.up) % span, a = (0.45 + 0.55 * Math.sin(p.ph + t * p.f)) * (1 - dy / span) * mk;
      if (a <= 0.02) continue;
      ctx.globalAlpha = a; ctx.fillStyle = p.css; ctx.fillRect(p.x, p.y - dy, p.s, p.s);
    }
    ctx.globalAlpha = 1;
    this.rings(true);
    ctx.globalCompositeOperation = 'source-over';
  };

  LightRings.prototype.kick = function () {
    if (this.reduce || !this.armed || this.running || !this.visible || document.hidden) return;
    this.running = true; this.last = 0; requestAnimationFrame(this._frame);
  };

  LightRings.prototype.frame = function (ts) {
    if (!this.visible || document.hidden) { this.running = false; return; }
    var dt = this.last ? Math.min(0.05, (ts - this.last) / 1000) : 0.016;
    // phones draw at about 30 fps to save battery
    if (this.mobile && this.last && ts - this.last < 30) { requestAnimationFrame(this._frame); return; }
    this.last = ts;
    this.speed += (this.target - this.speed) * Math.min(1, dt * 2.5);
    this.t += dt * this.speed;
    this.draw();
    requestAnimationFrame(this._frame);
  };

  window.LightRings = LightRings;
})();
