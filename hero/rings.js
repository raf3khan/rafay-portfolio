/* Light rings: a long-exposure field of light rings orbiting a glowing chart of particles.
   Drawn in code (no images). new LightRings(canvas, { theme: 'dark'|'light', reduce, cx, cy })
   No dependencies. Pauses when off screen or the tab is hidden. */
(function () {
  'use strict';
  function rnd(s) { return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

  // colour by distance from the centre (0..1): warm core, red band, white band, blue field
  var BANDS = [
    [0.00, [200, 170, 140]], [0.05, [230, 150, 90]], [0.09, [235, 105, 55]], [0.13, [240, 45, 35]],
    [0.20, [225, 30, 40]], [0.24, [190, 190, 192]], [0.30, [175, 185, 210]], [0.34, [90, 140, 255]],
    [0.46, [60, 100, 230]], [0.62, [70, 90, 190]], [1.00, [60, 70, 150]]
  ];
  var BANDS_LIGHT = [
    [0.00, [190, 110, 20]], [0.05, [215, 110, 30]], [0.09, [220, 80, 30]], [0.13, [205, 35, 30]],
    [0.20, [190, 25, 35]], [0.24, [95, 100, 115]], [0.30, [85, 95, 125]], [0.34, [40, 90, 210]],
    [0.46, [35, 75, 190]], [0.62, [50, 70, 160]], [1.00, [80, 90, 150]]
  ];
  function band(t, B) {
    for (var i = 1; i < B.length; i++) if (t <= B[i][0]) {
      var a = B[i - 1], b = B[i], k = (t - a[0]) / (b[0] - a[0]);
      var c = [0, 1, 2].map(function (j) { return a[1][j] + (b[1][j] - a[1][j]) * k; });
      var g = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
      return c.map(function (v) { return Math.round(g + (v - g) * 0.62); });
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
    // computers and newer phones start moving at once; slow phones (few cores, little memory) and
    // data saver keep the first frame still until the visitor's first move, scroll, tap or key
    this.armed = false;
    function arm() { if (self.armed) return; self.armed = true; ['pointermove', 'scroll', 'touchstart', 'keydown'].forEach(function (e) { removeEventListener(e, arm); }); self.kick(); }
    ['pointermove', 'scroll', 'touchstart', 'keydown'].forEach(function (e) { addEventListener(e, arm, { passive: true }); });
    var nav = navigator, slow = (nav.connection && nav.connection.saveData) || (nav.deviceMemory && nav.deviceMemory < 4) || (nav.hardwareConcurrency && nav.hardwareConcurrency < 4);
    if (!slow) arm();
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
      var u = R(), t0 = this.mobile ? 0.034 : 0.027, t = t0 + Math.pow(u, 1.25) * (1 - t0);
      var r = t * this.rmax, bi = Math.min(NB - 1, Math.round(Math.pow(t, 0.9) * (NB - 1) + (R() - 0.5) * 0.8));
      var om = 0.05 + 0.32 / Math.sqrt(t * 14 + 0.2);            // inner rings turn faster
      var len = Math.min(2.4, (this.mobile ? 60 : 110) / r * (0.5 + R() * 1.8));
      if (t > 0.6 && R() < 0.55) len = 0.012;                      // outer field: dots
      this.buckets[Math.max(0, Math.min(NB - 1, bi))].p.push({ r: r, a: R() * 6.283, om: om * (0.85 + R() * 0.3), len: len, w: t < 0.32 ? (R() < 0.3 ? 2 : 1) : (R() < 0.12 ? 2 : 1) });
    }
    this.halos = [];
    for (i = 0; i < (this.mobile ? 35 : 60); i++) { var ht0 = 0.035 + Math.pow(R(), 1.3) * 0.8; this.halos.push({ r: ht0 * this.rmax, c: band(ht0, B) }); }
    // the black hole: its shadow, and the inner disc light bent up over the top of it
    this.hole = this.rmax * (this.mobile ? 0.024 : 0.019);
    this.lens = [];
    for (i = 0; i < (this.mobile ? 260 : 420); i++) {
      var q = Math.pow(R(), 1.4);
      this.lens.push({ r: this.hole * (1.08 + q * 0.75), a: R() * 6.283, om: 0.5 - q * 0.3, len: 0.25 + R() * 0.9, c: band(0.03 + q * 0.2, B), w: R() < 0.25 ? 1.6 : 0.8 });
    }
    // faint stars
    this.stars = [];
    for (i = 0; i < (this.mobile ? 60 : 140); i++) this.stars.push({ x: R() * w, y: R() * this.cy * 0.95, s: 0.4 + R() * 0.9, ph: R() * 6.283 });
    this.bake();
  };

  // the stars are drawn once into an offscreen canvas
  LightRings.prototype.bake = function () {
    var light = this.theme === 'light', d = this.dpr, w = this.w, h = this.h, i, p;
    function off(cw, ch) { var c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(cw * d)); c.height = Math.max(1, Math.ceil(ch * d)); var x = c.getContext('2d'); x.scale(d, d); return [c, x]; }
    var st = off(w, h);
    for (i = 0; i < this.stars.length; i++) {
      p = this.stars[i]; st[1].fillStyle = light ? 'rgba(40,45,60,' + (0.1 + 0.2 * (0.5 + 0.5 * Math.sin(p.ph))).toFixed(2) + ')' : 'rgba(220,230,255,' + (0.15 + 0.3 * (0.5 + 0.5 * Math.sin(p.ph))).toFixed(2) + ')';
      st[1].fillRect(p.x, p.y, p.s, p.s);
    }
    this.starLayer = st[0];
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
      ctx.strokeStyle = 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + ((front ? (light ? 0.6 : 0.7) : (light ? 0.3 : 0.36)) * dim).toFixed(3) + ')';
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
    // a soft glow round the hole
    var g = ctx.createRadialGradient(this.cx, this.cy, 0, this.cx, this.cy, this.rmax * 0.12);
    g.addColorStop(0, light ? 'rgba(255,170,80,0.18)' : 'rgba(255,190,130,0.22)'); g.addColorStop(0.5, light ? 'rgba(255,150,70,0.08)' : 'rgba(255,150,80,0.1)'); g.addColorStop(1, 'rgba(255,120,60,0)');
    ctx.fillStyle = g; ctx.save(); ctx.translate(this.cx, this.cy); ctx.scale(1, this.tilt * 1.6); ctx.translate(-this.cx, -this.cy);
    ctx.beginPath(); ctx.arc(this.cx, this.cy, this.rmax * 0.12, 0, 6.2832); ctx.fill(); ctx.restore();
    // light from the far side of the disc, bent over the top of the hole
    var hx = this.cx, hy = this.cy - this.hole * 0.15, H0 = this.hole;
    for (var i = 0; i < this.lens.length; i++) {
      var p = this.lens[i], a1 = (p.a - p.om * t) % 6.2832, a0 = a1 - p.len;
      // the arc reads brightest across the top and fades down the sides
      var mid = (a0 + a1) / 2, up = Math.max(0, -Math.sin(mid));
      if (up < 0.05) continue;
      ctx.globalAlpha = (light ? 0.5 : 0.55) * up;
      ctx.strokeStyle = 'rgb(' + p.c[0] + ',' + p.c[1] + ',' + p.c[2] + ')'; ctx.lineWidth = p.w;
      ctx.beginPath(); ctx.ellipse(hx, hy, p.r, p.r * 0.92, 0, a0, a1); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // the shadow: a soft-edged dark disc with a faint photon ring
    ctx.globalCompositeOperation = 'source-over';
    var sh = ctx.createRadialGradient(hx, hy, H0 * 0.6, hx, hy, H0 * 1.05);
    var bg = light ? '22,22,26' : '6,6,8';
    sh.addColorStop(0, 'rgba(' + bg + ',1)'); sh.addColorStop(0.85, 'rgba(' + bg + ',1)'); sh.addColorStop(1, 'rgba(' + bg + ',0)');
    ctx.fillStyle = sh; ctx.beginPath(); ctx.arc(hx, hy, H0 * 1.05, 0, 6.2832); ctx.fill();
    ctx.globalCompositeOperation = light ? 'source-over' : 'lighter';
    ctx.strokeStyle = light ? 'rgba(200,120,60,0.45)' : 'rgba(255,200,150,0.35)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(hx, hy, H0 * 0.98, 0, 6.2832); ctx.stroke();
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
