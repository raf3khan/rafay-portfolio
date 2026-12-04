/* ASCII hero: samples an image's brightness into a monospace character grid on a canvas.
   Hover (or touch) brightens the glyphs: "spot" lights a soft circle around the pointer,
   "whole" lifts the entire image. No dependencies, CSP friendly (no eval, same origin image). */
(function (root) {
  'use strict';
  var RAMP = " .'`^:-~<>*+=%xX$#&0B@WM";

  var PALETTES = {
    green: { bg0: '#0d130f', bg1: '#111a14', lo: [28, 64, 38], mid: [48, 209, 88], hi: [214, 255, 224], glow: '48,209,88' },
    // light paper: dense means dark ink, and the light deepens the ink toward the site green
    ink: { light: true, bg0: '#fafaf9', bg1: '#f3f3f1', lo: [178, 186, 180], mid: [96, 112, 101], hi: [22, 28, 24], glow: '31,158,70', hot: [24, 150, 66] }
  };

  function lerp(a, b, t) { return a + (b - a) * t; }
  function mix(c1, c2, t) { return [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)]; }

  function AsciiPortrait(canvas, opts) {
    opts = opts || {};
    this.cv = canvas; this.ctx = canvas.getContext('2d');
    this.img = opts.image;
    this.colorImg = opts.colorImage || null;    // optional: a colour copy of the scene, so each glyph keeps the photo's own colour
    this.palette = PALETTES[opts.palette] || PALETTES.green;
    this.mode = opts.mode || 'spot';           // 'spot' or 'whole'
    this.fontSize = opts.fontSize || 10;        // css px per glyph row
    this.font = opts.font || '"Geist Mono", ui-monospace, Menlo, monospace';
    this.valign = opts.valign || 'bottom';
    this.zoom = opts.zoom || 1;
    this.fit = opts.fit || 'square';         // 'square' (portrait) or 'cover' (a scene that fills the frame)              // >1 crops in on the face   // 'bottom' (shoulders sit on the edge) or 'top'
    this.frame = opts.frame || null;            // [x0, x1]: share of the image width to fit across the canvas, top aligned (phones); below it stays a quiet field
    this.align = opts.align || 'center';        // where the photo sits when the canvas is wider: 'center' | 'right'
    this.fill = opts.fill !== false;
    this.detail = opts.detail != null ? opts.detail : 0.5;
    this.contrast = opts.contrast || 5.5;
    this.lift = opts.lift || 0.45;
    this.focus = opts.focus || [0.5, 0.42, 0.17, 0.4];   // centre x, centre y, inner and outer radius, as a share of the photo            // keep a sparse field outside the photo
    this.transparent = !!opts.transparent;      // let the page show through instead of painting a backdrop
    this.reduce = opts.reduce != null ? opts.reduce : (root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
    this.ptr = { x: -9999, y: -9999, tx: -9999, ty: -9999, on: 0, ton: 0 };
    this.intro = (this.reduce || opts.intro === false) ? 1 : 0;
    this.chunked = opts.intro === false;   // first paint spread over a few frames, a band of rows at a time, so no frame is long
    this.seedT = 0; this.dirty = true; this.running = false; this.visible = true;
    this._bind();
    this.resize();
  }

  AsciiPortrait.prototype.setPalette = function (p) { this.palette = PALETTES[p] || this.palette; this._colors(); this.dirty = true; this._kick(); };
  AsciiPortrait.prototype.setMode = function (m) { this.mode = m; this.dirty = true; this._kick(); };

  AsciiPortrait.prototype._colors = function () {
    // 32 colour buckets from dim to bright, so each frame sets fillStyle at most 32 times
    var P = this.palette, out = [];
    for (var k = 0; k < 32; k++) {
      var t = k / 31, c = t < 0.55 ? mix(P.lo, P.mid, t / 0.55) : mix(P.mid, P.hi, (t - 0.55) / 0.45);
      var a = lerp(0.35, 1, Math.min(1, t * 1.6));
      out.push('rgba(' + (c[0] | 0) + ',' + (c[1] | 0) + ',' + (c[2] | 0) + ',' + a.toFixed(3) + ')');
    }
    this.cols32 = out;
    if (P.hot) {                                   // light paper: a second set of buckets, tinted toward the accent
      var hot = [];
      for (k = 0; k < 32; k++) { var u = k / 31, hc = mix(P.lo, P.hot, Math.min(1, u * 1.3)); hot.push('rgba(' + (hc[0] | 0) + ',' + (hc[1] | 0) + ',' + (hc[2] | 0) + ',' + lerp(0.5, 1, u).toFixed(3) + ')'); }
      this.hot32 = hot;
    } else this.hot32 = null;
  };

  AsciiPortrait.prototype.resize = function () {
    var r = this.cv.getBoundingClientRect(), d = Math.min(root.devicePixelRatio || 1, 2);
    this.w = Math.max(1, r.width); this.h = Math.max(1, r.height); this.dpr = d;
    this.cv.width = Math.round(this.w * d); this.cv.height = Math.round(this.h * d);
    this.ctx.setTransform(d, 0, 0, d, 0, 0);
    this.cw = this.fontSize * 0.6; this.ch = this.fontSize * 1.18;
    this.nc = Math.ceil(this.w / this.cw); this.nr = Math.ceil(this.h / this.ch);
    this._colors(); this._sample(); this.dirty = true; this.rowsDone = this.chunked ? 0 : 1e9; this._kick();
  };

  AsciiPortrait.prototype._sample = function () {
    var nc = this.nc, nr = this.nr, img = this.img;
    // where the photo lands: a square that fills the height (or width, if narrower), centred or right aligned
    var side = Math.min(this.w, this.h * 1.0);
    if (this.w < this.h) side = this.w;
    side *= this.zoom;
    var ox = this.align === 'right' ? this.w - side : (this.w - side) / 2, oy = this.valign === 'top' ? 0 : this.h - side;
    if (this.zoom > 1) oy = Math.min(0, this.h * 0.5 - this.focus[1] * side);   // cropped in: keep the face near the middle
    if (this.fit === 'cover') {                    // a wide scene: always fit the height so the top (the spire) is never cut;
      var sc = this.h / img.height, dw = img.width * sc, dh = img.height * sc;   // narrower frames crop the empty left side instead
      ox = this.align === 'right' ? this.w - dw : this.align === 'left' ? 0 : (this.w - dw) / 2; oy = this.h - dh; side = dh;
      if (this.frame) { sc = this.w / ((this.frame[1] - this.frame[0]) * img.width); dw = img.width * sc; dh = img.height * sc; ox = -this.frame[0] * dw; oy = 0; side = dh; }
      this._cover = [ox, oy, dw, dh];
    } else this._cover = null;
    this.photo = { x: ox, y: oy, s: side };
    var off = document.createElement('canvas'); off.width = nc; off.height = nr;
    var o = off.getContext('2d');
    // cell-sized sampling: draw the photo scaled into the grid, then edge-extend for the field around it
    o.fillStyle = '#000'; o.fillRect(0, 0, nc, nr);
    var sx = ox / this.cw, sy = oy / this.ch, sw = side / this.cw, sh = side / this.ch;
    o.imageSmoothingQuality = 'high';
    if (this._cover) {
      var C = this._cover;
      // wider frames: stretch the image's empty left edge (sky, far shore, river) across the gap so the rows run on unbroken
      if (C[0] > 0) o.drawImage(img, 0, 0, Math.max(1, img.width * 0.02), img.height, 0, C[1] / this.ch, C[0] / this.cw + 1, C[3] / this.ch);
      o.drawImage(img, C[0] / this.cw, C[1] / this.ch, C[2] / this.cw, C[3] / this.ch);
    }
    else o.drawImage(img, sx, sy, sw, sh);
    var data = o.getImageData(0, 0, nc, nr).data;
    this.rgbq = null;
    if (this.colorImg) {                        // same placement as the brightness map; each cell keeps the photo's hue and saturation (24 x 4 bins)
      var oc = document.createElement('canvas'); oc.width = nc; oc.height = nr;
      var o2 = oc.getContext('2d'), ci = this.colorImg, C2 = this._cover;
      o2.imageSmoothingQuality = 'high';
      if (C2) {
        if (C2[0] > 0) o2.drawImage(ci, 0, 0, Math.max(1, ci.width * 0.02), ci.height, 0, C2[1] / this.ch, C2[0] / this.cw + 1, C2[3] / this.ch);
        o2.drawImage(ci, C2[0] / this.cw, C2[1] / this.ch, C2[2] / this.cw, C2[3] / this.ch);
      } else o2.drawImage(ci, sx, sy, sw, sh);
      var cd = o2.getImageData(0, 0, nc, nr).data, q = new Uint8Array(nc * nr);
      for (var qi = 0; qi < nc * nr; qi++) {
        var R0 = cd[qi * 4] / 255, G0 = cd[qi * 4 + 1] / 255, B0 = cd[qi * 4 + 2] / 255, mx = Math.max(R0, G0, B0), mn = Math.min(R0, G0, B0), dl = mx - mn, hu = 0;
        if (dl > 0) hu = mx === R0 ? ((G0 - B0) / dl + 6) % 6 : mx === G0 ? (B0 - R0) / dl + 2 : (R0 - G0) / dl + 4;
        q[qi] = Math.min(23, (hu / 6 * 24) | 0) * 4 + Math.min(3, ((mx > 0 ? dl / mx : 0) * 4) | 0);
      }
      this.rgbq = q;
    }
    var L = new Float32Array(nc * nr), FD = new Float32Array(nc * nr).fill(1), i, x, y;
    for (i = 0; i < nc * nr; i++) L[i] = (0.2126 * data[i * 4] + 0.7152 * data[i * 4 + 1] + 0.0722 * data[i * 4 + 2]) / 255;
    // field outside the photo: the photo's own backdrop tone, with a slow falloff so it never looks pasted on
    var px0 = Math.floor(sx), px1 = Math.ceil(sx + sw), py0 = Math.floor(sy);
    for (y = 0; y < nr; y++) for (x = 0; x < nc; x++) {
      var py1 = Math.ceil(sy + sh);
      if (this._cover || (x >= px0 && x < px1 && y >= py0 && y < py1)) continue;
      var cx = Math.min(Math.max(x, px0 + 1), px1 - 2), cy = Math.min(Math.max(y, py0 + 1), py1 - 2);
      var edge = L[cy * nc + cx], dist = Math.max(px0 - x, x - px1, py0 - y, y - py1, 0) / Math.max(nc, 1);
      L[y * nc + x] = this.fill ? edge : 0;
      FD[y * nc + x] = 1 - Math.min(dist * (y >= py1 ? 6 : 1.4), 0.85);
    }
    // local contrast: lift detail (glasses, smile, collar) against a blurred copy
    var B = new Float32Array(nc * nr);
    for (y = 0; y < nr; y++) for (x = 0; x < nc; x++) {
      var s = 0, n = 0;
      for (var dy = -2; dy <= 2; dy++) for (var dx = -2; dx <= 2; dx++) {
        var xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= nc || yy >= nr) continue; s += L[yy * nc + xx]; n++;
      }
      B[y * nc + x] = s / n;
    }
    var base = new Float32Array(nc * nr), jit = new Float32Array(nc * nr), F = this.focus;
    for (y = 0; y < nr; y++) for (x = 0; x < nc; x++) {
      i = y * nc + x;
      // focus: the face and shirt get their shadows lifted, the backdrop falls back to sparse glyphs
      var u = ((x + 0.5) * this.cw - ox) / side - F[0], q = (((y + 0.5) * this.ch - oy) / side - F[1]) * 0.8;
      if (q > 0) q = 0;                          // below the face the mask is a column, so the shirt and tie stay
      var dd = Math.sqrt(u * u + q * q), e = Math.max(0, Math.min(1, (dd - F[2]) / (F[3] - F[2])));
      e = e * e * (3 - 2 * e);
      if (this._cover) e = 0;                    // scenes have no face to protect
      var v = L[i] + this.detail * (L[i] - B[i]);
      v = Math.max(0, Math.min(1, (v - 0.02) / 0.66));
      v = Math.pow(v, this._cover ? 1 : this.lift + (1 - this.lift) * e);   // split-lit portrait: open the shadow side of the face
      var K = this.contrast, s0 = 1 / (1 + Math.exp(0.4 * K)), s1 = 1 / (1 + Math.exp(-0.6 * K));
      v = (1 / (1 + Math.exp(-(v - 0.4) * K)) - s0) / (s1 - s0);
      v *= (1 - 0.82 * e) * FD[i];
      base[i] = 0.08 + v * 0.92;                  // never fully empty: the whole frame is covered, like the reference
      jit[i] = Math.random();
    }
    this.base = base; this.jit = jit;
  };

  AsciiPortrait.prototype._bind = function () {
    var self = this, cv = this.cv;
    function at(e) { var r = cv.getBoundingClientRect(); self.ptr.tx = e.clientX - r.left; self.ptr.ty = e.clientY - r.top; }
    cv.addEventListener('pointerenter', function (e) { at(e); if (self.ptr.x < -999) { self.ptr.x = self.ptr.tx; self.ptr.y = self.ptr.ty; } self.ptr.ton = 1; self._kick(); });
    cv.addEventListener('pointermove', function (e) { at(e); self.ptr.ton = 1; self._kick(); });
    cv.addEventListener('pointerdown', function (e) { at(e); self.ptr.x = self.ptr.tx; self.ptr.y = self.ptr.ty; self.ptr.ton = 1; self._kick(); });
    cv.addEventListener('pointerleave', function () { self.ptr.ton = 0; self._kick(); });
    cv.addEventListener('pointerup', function (e) { if (e.pointerType !== 'mouse') { self.ptr.ton = 0; self._kick(); } });
    cv.addEventListener('pointercancel', function () { self.ptr.ton = 0; self._kick(); });
    if ('ResizeObserver' in root) new ResizeObserver(function () { self.resize(); }).observe(cv);
    if ('IntersectionObserver' in root) new IntersectionObserver(function (en) { self.visible = en[0].isIntersecting; if (self.visible) self._kick(); }).observe(cv);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) self._kick(); });
  };

  AsciiPortrait.prototype._kick = function () {
    if (this.running) return; this.running = true;
    var self = this; this.last = 0;
    requestAnimationFrame(function f(t) { self._tick(t, f); });
  };

  AsciiPortrait.prototype._tick = function (t, f) {
    var dt = this.last ? Math.min(64, t - this.last) : 16; this.last = t;
    var p = this.ptr, k = this.reduce ? 1 : 1 - Math.pow(0.001, dt / 1000 * 2.2);
    p.x += (p.tx - p.x) * Math.min(1, k * 1.6); p.y += (p.ty - p.y) * Math.min(1, k * 1.6);
    p.on += (p.ton - p.on) * (this.reduce ? 1 : 1 - Math.pow(0.001, dt / 1000 * 1.4));
    if (this.intro < 1) this.intro = Math.min(1, this.intro + dt / 1100);
    var moving = Math.abs(p.tx - p.x) > 0.3 || Math.abs(p.ty - p.y) > 0.3 || Math.abs(p.ton - p.on) > 0.004 || this.intro < 1;
    // a gentle shimmer swaps a few glyphs a few times a second (off with reduced motion)
    var shimmer = !this.reduce && t - this.seedT > 120, swapped = [];
    if (shimmer) { this.seedT = t; var n = (this.jit.length * 0.02) | 0; for (var s = 0; s < n; s++) { var c = (Math.random() * this.jit.length) | 0; this.jit[c] = Math.random(); swapped.push(c); } }
    var still = !moving && !this.dirty && p.on < 0.004;
    if (this.rowsDone < this.nr && p.on < 0.004 && !moving) {
      var r0 = this.rowsDone, r1 = Math.min(this.nr, r0 + 6), cells = [];
      for (var ry = r0; ry < r1; ry++) for (var rx = 0; rx < this.nc; rx++) cells.push(ry * this.nc + rx);
      if (r0 === 0 && !this.transparent) this._draw(); else this._redrawCells(cells);
      this.rowsDone = r1; this.dirty = false;
    }
    else if (moving || this.dirty || (shimmer && !still)) { this._draw(); this.dirty = false; this.rowsDone = 1e9; }
    else if (shimmer) this._redrawCells(swapped);   // idle: repaint only the few glyphs that changed
    if (!this.visible || document.hidden || (this.reduce && !moving)) { this.running = false; return; }
    requestAnimationFrame(f);
  };

  AsciiPortrait.prototype._rgb = function (q, lv, on) {
    // hue and saturation come from the photo; brightness comes from the glyph's density, so the scene keeps its contrast
    var t = lv / 3, h = ((q >> 2) + 0.5) / 24, sat = Math.min(1, ((q & 3) + 0.5) / 4 * 1.35), v, a;
    if (this.palette.light) { sat = Math.min(1, sat * 1.5); v = 0.6 - 0.22 * t - on * 0.08; a = 0.65 + 0.35 * t; }
    else { v = Math.min(1, 0.55 + 0.45 * t + on * 0.2); a = Math.min(1, 0.6 + 0.4 * t + on * 0.2); }
    var i = (h * 6) | 0, f = h * 6 - i, P = v * (1 - sat), Q = v * (1 - f * sat), T = v * (1 - (1 - f) * sat), r, g, b;
    switch (i % 6) { case 0: r = v; g = T; b = P; break; case 1: r = Q; g = v; b = P; break; case 2: r = P; g = v; b = T; break;
      case 3: r = P; g = Q; b = v; break; case 4: r = T; g = P; b = v; break; default: r = v; g = P; b = Q; }
    return 'rgba(' + (r * 255 | 0) + ',' + (g * 255 | 0) + ',' + (b * 255 | 0) + ',' + a.toFixed(2) + ')';
  };

  AsciiPortrait.prototype._font = function () { return '500 ' + this.fontSize + 'px ' + this.font; };

  AsciiPortrait.prototype._glyph = function (i) {
    var v = this.base[i], gi = Math.round(v * 0.92 * (RAMP.length - 1) + (this.jit[i] - 0.5) * 3.2);
    return [gi > RAMP.length - 1 ? RAMP.length - 1 : gi, Math.min(31, (v * 31) | 0)];
  };

  AsciiPortrait.prototype._redrawCells = function (cells) {
    var ctx = this.ctx, nc = this.nc, cw = this.cw, ch = this.ch;
    ctx.font = this._font(); ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
    for (var j = 0; j < cells.length; j++) {
      var i = cells[j], x = (i % nc) * cw, y = ((i / nc) | 0) * ch, g = this._glyph(i);
      if (this.transparent) ctx.clearRect(x, y, cw, ch); else { ctx.fillStyle = this._bg; ctx.fillRect(x, y, cw, ch); }
      if (g[0] >= 1) { ctx.fillStyle = this.rgbq ? this._rgb(this.rgbq[i], Math.min(3, (this.base[i] * 4) | 0), 0) : this.cols32[g[1]]; ctx.fillText(RAMP[g[0]], x + cw / 2, y + ch / 2); }
    }
  };

  AsciiPortrait.prototype._draw = function () {
    var ctx = this.ctx, w = this.w, h = this.h, P = this.palette, nc = this.nc, nr = this.nr;
    var cw = this.cw, ch = this.ch, base = this.base, jit = this.jit, p = this.ptr;
    if (this.transparent) ctx.clearRect(0, 0, w, h);
    else {
      var g = ctx.createLinearGradient(0, 0, w * 0.3, h);
      g.addColorStop(0, P.bg0); g.addColorStop(1, P.bg1);
      this._bg = g; ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    }
    var R = RAMP.length - 1, rad = Math.max(90, Math.min(w, h) * 0.28), inv = 1 / (rad * rad);
    var spot = this.mode === 'spot', on = p.on, lift = spot ? on * 0.05 : on * 0.3;
    var introRow = this.intro * (nr + 12);
    var buckets = this._b || (this._b = []), b, k;
    for (k = 0; k < 64; k++) { if (!buckets[k]) buckets[k] = []; buckets[k].length = 0; }
    var hot = this.hot32, rgbq = this.rgbq, cb = rgbq ? (this._cb || (this._cb = {})) : null;
    if (cb) for (k in cb) cb[k].length = 0;
    for (var y = 0; y < nr; y++) {
      var reveal = introRow - y; if (reveal <= 0) continue;
      var rv = Math.min(1, reveal / 12), py = y * ch + ch * 0.5, dy2 = (py - p.y) * (py - p.y);
      for (var x = 0; x < nc; x++) {
        var i = y * nc + x, v = base[i], boost = 0;
        if (spot && on > 0.003) { var px = x * cw + cw * 0.5, d2 = (px - p.x) * (px - p.x) + dy2; if (d2 < rad * rad * 4) boost = on * 0.8 * Math.exp(-d2 * inv) * (0.35 + v); }
        boost += lift * (0.2 + v);
        // light mostly changes colour; glyphs only get a little denser, so the face never turns into a solid block
        var vc = (v + boost) * rv, vg = (v + boost * 0.2) * rv;
        if (vc > 1) vc = 1; if (vg > 1) vg = 1;
        var gi = Math.round(vg * 0.92 * R + (jit[i] - 0.5) * 3.2);
        if (gi < 1) continue; if (gi > R) gi = R;
        if (cb) { var ck = rgbq[i] * 4 + Math.min(3, (vc * 4) | 0); (cb[ck] || (cb[ck] = [])).push(i, gi); continue; }
        b = Math.min(31, (vc * 31) | 0);
        // on light paper the light shows as the accent colour, stippled in by a fixed per-cell threshold
        if (hot && boost * 2.6 > ((i * 7919) % 97) / 97) b += 32;
        buckets[b].push(i, gi);
      }
    }
    ctx.font = this._font(); ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
    if (cb) for (k in cb) {                     // photo colours: lifted on dark so the night sky still reads, kept deep on paper
      var cl = cb[k]; if (!cl.length) continue;
      ctx.fillStyle = this._rgb(k >> 2, k & 3, on);
      for (var cj = 0; cj < cl.length; cj += 2) { var cc = cl[cj]; ctx.fillText(RAMP[cl[cj + 1]], (cc % nc) * cw + cw / 2, ((cc / nc) | 0) * ch + ch / 2); }
    }
    for (k = 0; k < 64; k++) {
      var list = buckets[k]; if (!list.length) continue;
      ctx.fillStyle = k < 32 ? this.cols32[k] : hot[k - 32];
      for (var j = 0; j < list.length; j += 2) { var c = list[j]; ctx.fillText(RAMP[list[j + 1]], (c % nc) * cw + cw / 2, ((c / nc) | 0) * ch + ch / 2); }
    }
    // soft bloom under the pointer, so the light feels like it spills off the glyphs
    if (on > 0.01 && !P.light && (!rgbq || spot)) {
      var glow = rgbq ? '255,170,90' : P.glow;      // photo colours: a warm light, like the engine flame
      ctx.globalCompositeOperation = 'lighter';
      var gr = spot ? ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, rad * 1.3) : ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, Math.max(w, h) * 0.7);
      gr.addColorStop(0, 'rgba(' + glow + ',' + (0.16 * on).toFixed(3) + ')'); gr.addColorStop(1, 'rgba(' + glow + ',0)');
      ctx.fillStyle = gr; ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'source-over';
    }
  };

  root.AsciiPortrait = AsciiPortrait;
})(window);
