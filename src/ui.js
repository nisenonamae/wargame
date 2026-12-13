/* ===== 画面 ===== */
(function () {
'use strict';
var K = window.__kaisen;
var $ = function (id) { return document.getElementById(id); };
var COL = { blue: '#2d5fb4', red: '#b83d2c', blueD: '#1b3f80', redD: '#7e2418', blueL: '#9cb8ee', redL: '#f2a698', gold: '#e3b234', ink: '#1f2622' };
var S = {
  b: null, clock: null, seed: 1, mode: 'cpu', side: 'blue', god: false, flip: false,
  running: false, speed: 5, view: { s: 0.4, ox: 0, oy: 0 }, cw: 800, ch: 600, dpr: 1,
  sel: null, run: false, gesture: null, ptrs: {}, terrain: null, dirty: true, logSeq: 0, resultShown: false, lastCard: 0
};
var canvas = $('map'), g = canvas.getContext('2d');
function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function nowMs() { return (window.performance && performance.now) ? performance.now() : Date.now(); }
function angDiff(a, b) { var d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; }
function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
function lsGet(k, d) { try { var v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } }
function lsPut(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
function couriersOn() { return lsGet('ks-courier', '1') !== '0'; }

/* --- 見る位置 --- */
function toScreen(x, y) { if (S.flip) { x = K.W - x; y = K.H - y; } return { x: x * S.view.s + S.view.ox, y: y * S.view.s + S.view.oy }; }
function toWorld(sx, sy) { var x = (sx - S.view.ox) / S.view.s, y = (sy - S.view.oy) / S.view.s; return S.flip ? { x: K.W - x, y: K.H - y } : { x: x, y: y }; }
function layout() {
  var top = $('bar').getBoundingClientRect().height || 48, dpr = window.devicePixelRatio || 1;
  var cw = window.innerWidth, ch = Math.max(100, window.innerHeight - top);
  canvas.style.top = top + 'px'; canvas.style.width = cw + 'px'; canvas.style.height = ch + 'px';
  canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
  S.cw = cw; S.ch = ch; S.dpr = dpr; S.dirty = true;
}
function fit() {
  var s = Math.min(S.cw / K.W, S.ch / K.H) * 0.97;
  S.view.s = s; S.view.ox = (S.cw - K.W * s) / 2; S.view.oy = (S.ch - K.H * s) / 2; S.dirty = true;
}
function zoomAt(f, sx, sy) {
  var s2 = clamp(S.view.s * f, Math.min(S.cw / K.W, S.ch / K.H) * 0.6, 8), k = s2 / S.view.s;
  S.view.ox = sx - (sx - S.view.ox) * k; S.view.oy = sy - (sy - S.view.oy) * k; S.view.s = s2; S.dirty = true;
}

/* --- 地形の絵(最初に1回だけ描く) --- */
function buildTerrain() {
  var b = S.b, map = b.map, sc = 2, pw = K.W / sc, ph = K.H / sc;
  var c = document.createElement('canvas'); c.width = pw; c.height = ph;
  var cg = c.getContext('2d'), img = cg.createImageData(pw, ph), d = img.data;
  var GW = K.GW, GH = K.GH, CELL = K.CELL, hmin = 1e9, hmax = -1e9;
  for (var i = 0; i < map.h.length; i++) { hmin = Math.min(hmin, map.h[i]); hmax = Math.max(hmax, map.h[i]); }
  function hb(x, y) { // なめらかな高さ
    var fx = x / CELL - 0.5, fy = y / CELL - 0.5, x0 = clamp(Math.floor(fx), 0, GW - 1), y0 = clamp(Math.floor(fy), 0, GH - 1), x1 = Math.min(GW - 1, x0 + 1), y1 = Math.min(GH - 1, y0 + 1), tx = clamp(fx - x0, 0, 1), ty = clamp(fy - y0, 0, 1);
    var a = map.h[y0 * GW + x0], bb = map.h[y0 * GW + x1], cc = map.h[y1 * GW + x0], dd = map.h[y1 * GW + x1];
    return a + (bb - a) * tx + (cc - a) * ty + (a - bb - cc + dd) * tx * ty;
  }
  var H = new Float32Array(pw * ph);
  for (var py = 0; py < ph; py++) for (var px = 0; px < pw; px++) H[py * pw + px] = hb(px * sc + sc / 2, py * sc + sc / 2);
  // 高さをならしてから陰をつける(升目の角が見えないように)
  for (var pass = 0; pass < 3; pass++) {
    var T2 = new Float32Array(pw * ph);
    for (py = 0; py < ph; py++) for (px = 0; px < pw; px++) {
      var sum = 0, cnt = 0;
      for (var oy = -2; oy <= 2; oy++) { var yy = py + oy; if (yy < 0 || yy >= ph) continue; for (var ox = -2; ox <= 2; ox++) { var xx = px + ox; if (xx < 0 || xx >= pw) continue; sum += H[yy * pw + xx]; cnt++; } }
      T2[py * pw + px] = sum / cnt;
    }
    H = T2;
  }
  for (py = 0; py < ph; py++) for (px = 0; px < pw; px++) {
    var o = py * pw + px, h = H[o], t = (h - hmin) / Math.max(1, hmax - hmin);
    var hx = H[o + (px < pw - 1 ? 1 : 0)] - H[o - (px > 0 ? 1 : 0)], hy = H[o + (py < ph - 1 ? pw : 0)] - H[o - (py > 0 ? pw : 0)];
    var light = clamp(1 - (hx + hy) * 1.6, 0.72, 1.22); // 北西から光
    var r = 150 + 50 * t, gg = 168 + 26 * t, bl = 104 + 30 * t;
    var cont = Math.floor(h / 3) !== Math.floor(H[o + (px < pw - 1 ? 1 : 0)] / 3) || Math.floor(h / 3) !== Math.floor(H[o + (py < ph - 1 ? pw : 0)] / 3);
    var k = cont ? 0.86 : 1, q = o * 4;
    d[q] = clamp(r * light * k, 0, 255); d[q + 1] = clamp(gg * light * k, 0, 255); d[q + 2] = clamp(bl * light * k, 0, 255); d[q + 3] = 255;
  }
  cg.putImageData(img, 0, 0);
  // 森:木の冠をたくさん重ねる
  var rr = K.rng(b.seed * 31 + 7);
  for (var cy = 0; cy < GH; cy++) for (var cx = 0; cx < GW; cx++) {
    if (!map.forest[cy * GW + cx]) continue;
    for (var n = 0; n < 5; n++) {
      var x = (cx * CELL + rr() * CELL) / sc, y = (cy * CELL + rr() * CELL) / sc, rad = (3 + rr() * 4) / sc * 1.6;
      cg.fillStyle = 'rgba(28,58,32,0.35)'; cg.beginPath(); cg.arc(x + 1, y + 1.5, rad, 0, 6.3); cg.fill();
      cg.fillStyle = rr() < 0.5 ? '#3f6b3a' : '#4d7a43'; cg.beginPath(); cg.arc(x, y, rad, 0, 6.3); cg.fill();
    }
  }
  return c;
}

/* --- 描く --- */
function frac() { if (!S.running || !S.clock) return 1; return clamp(S.clock.frac(), 0, 1); }
function dispPos(u) { var f = frac(); return { x: u.px + (u.x - u.px) * f, y: u.py + (u.y - u.py) * f }; }
function dispFace(u) { var f = frac(); return u.pface + angDiff(u.pface, u.face) * f; }
function visible(u) { return S.god || u.side === S.side || !!(S.b.vis[S.side] && S.b.vis[S.side][u.id]); }
function hash(n) { n = Math.imul(n ^ (n >>> 16), 0x45d9f3b); n = Math.imul(n ^ (n >>> 16), 0x45d9f3b); return (n ^ (n >>> 16)) >>> 0; }
function idNum(u) { return parseInt(u.id.slice(1), 10) || 1; }
function draw() {
  S.dirty = false;
  var b = S.b, s = S.view.s; if (!b) return;
  g.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
  g.fillStyle = '#2a332c'; g.fillRect(0, 0, S.cw, S.ch);
  if (!S.terrain) S.terrain = buildTerrain();
  g.save();
  g.imageSmoothingEnabled = true;
  if (S.flip) { g.translate(S.view.ox + K.W * s, S.view.oy + K.H * s); g.rotate(Math.PI); g.drawImage(S.terrain, 0, 0, K.W * s, K.H * s); }
  else g.drawImage(S.terrain, S.view.ox, S.view.oy, K.W * s, K.H * s);
  g.restore();
  // 布陣の帯
  if (b.phase === 'deploy') ['blue', 'red'].forEach(function (side) {
    if (!S.god && side !== S.side) return;
    var y0 = side === 'blue' ? K.H - K.DEPLOY : 0, a = toScreen(0, y0), c = toScreen(K.W, y0 + K.DEPLOY);
    g.fillStyle = side === 'blue' ? 'rgba(45,95,180,0.12)' : 'rgba(184,61,44,0.12)';
    g.fillRect(Math.min(a.x, c.x), Math.min(a.y, c.y), Math.abs(c.x - a.x), Math.abs(c.y - a.y));
    g.strokeStyle = 'rgba(227,178,52,0.8)'; g.setLineDash([8, 6]); g.lineWidth = 1.5;
    var e = toScreen(0, side === 'blue' ? K.H - K.DEPLOY : K.DEPLOY), e2 = toScreen(K.W, side === 'blue' ? K.H - K.DEPLOY : K.DEPLOY);
    g.beginPath(); g.moveTo(e.x, e.y); g.lineTo(e2.x, e2.y); g.stroke(); g.setLineDash([]);
  });
  var list = b.units.filter(function (u) { return u.state !== 'gone' && visible(u); });
  // 命令の行き先(選んでいる自分の部隊)
  var su = S.sel ? K.getUnit(b, S.sel) : null;
  if (su && su.side === S.side && su.state === 'ok') drawOrder(su);
  list.forEach(function (u) { if (u.state === 'rout') drawUnit(u); });
  list.forEach(function (u) { if (u.state !== 'rout') drawUnit(u); });
  drawFx();
  drawMsgs();
  if (S.gesture && S.gesture.kind === 'order' && S.gesture.moved) drawGhost(S.gesture);
  list.forEach(function (u) { drawBadge(u); });
  drawScale();
  if (S.running) S.dirty = true;
}
function unitDims(u) { var T = K.TYPES[u.type], f = Math.max(1, Math.ceil(u.men / u.ranks)); return { w: f * T.sp, d: u.ranks * T.dp, files: f, T: T }; }
function corners(x, y, f, w, d) {
  var fx = Math.cos(f), fy = Math.sin(f), rx = -fy, ry = fx, hw = w / 2, hd = d / 2;
  return [[x + rx * hw + fx * hd, y + ry * hw + fy * hd], [x - rx * hw + fx * hd, y - ry * hw + fy * hd], [x - rx * hw - fx * hd, y - ry * hw - fy * hd], [x + rx * hw - fx * hd, y + ry * hw - fy * hd]];
}
function poly(pts) { g.beginPath(); pts.forEach(function (p, i) { var q = toScreen(p[0], p[1]); if (i) g.lineTo(q.x, q.y); else g.moveTo(q.x, q.y); }); g.closePath(); }
function drawUnit(u) {
  var p = dispPos(u), f = dispFace(u), D = unitDims(u), T = D.T, s = S.view.s;
  var col = u.side === 'blue' ? COL.blue : COL.red, dk = u.side === 'blue' ? COL.blueD : COL.redD;
  var sc = toScreen(p.x, p.y); if (sc.x < -200 || sc.y < -200 || sc.x > S.cw + 200 || sc.y > S.ch + 200) return;
  var rout = u.state === 'rout';
  if (s * T.sp >= 1.5) {
    // 近づくと、兵の一人ひとりが粒で見える
    var fx = Math.cos(f), fy = Math.sin(f), rx = -fy, ry = fx, n = Math.round(u.men), i = 0, id = idNum(u) * 7919;
    var sz = clamp(s * T.sp * (u.type === 'cav' || u.type === 'gen' ? 0.7 : 0.55), 1.2, 6), tnow = S.b.t;
    g.fillStyle = rout ? (u.side === 'blue' ? COL.blueL : COL.redL) : col;
    for (var r = 0; r < u.ranks && i < n; r++) for (var c = 0; c < D.files && i < n; c++, i++) {
      var h = hash(id + i), jx = ((h & 255) / 255 - 0.5), jy = (((h >>> 8) & 255) / 255 - 0.5);
      var lat = (c - (D.files - 1) / 2) * T.sp + jx * T.sp * 0.35, dep = ((u.ranks - 1) / 2 - r) * T.dp + jy * T.dp * 0.35;
      if (rout) { lat += jx * D.w * 0.7 + Math.sin(tnow * 0.3 + i) * 2; dep += jy * 50; }
      if (u.eng > 0 && r < 2) dep += Math.sin(tnow * 2.3 + i * 1.7) * 0.6;
      var q = toScreen(p.x + rx * lat + fx * dep, p.y + ry * lat + fy * dep);
      g.fillRect(q.x - sz / 2, q.y - sz / 2, sz, sz);
    }
    if (!rout) { var cs = corners(p.x, p.y, f, D.w, D.d), a = toScreen(cs[0][0], cs[0][1]), b2 = toScreen(cs[1][0], cs[1][1]); g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 1; g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b2.x, b2.y); g.stroke(); }
  } else {
    var w = Math.max(D.w, 4 / s), dd = Math.max(D.d, 3 / s);
    if (rout) {
      g.fillStyle = u.side === 'blue' ? 'rgba(156,184,238,0.55)' : 'rgba(242,166,152,0.55)';
      var id2 = idNum(u) * 31;
      for (var k = 0; k < 14; k++) { var hh = hash(id2 + k), ox = ((hh & 255) / 255 - 0.5) * w * 1.4, oy = (((hh >>> 8) & 255) / 255 - 0.5) * 60; var qq = toScreen(p.x + ox, p.y + oy); g.fillRect(qq.x - 1.5, qq.y - 1.5, 3, 3); }
      return;
    }
    var cs2 = corners(p.x, p.y, f, w, dd);
    poly(cs2); g.fillStyle = col; g.globalAlpha = 0.88; g.fill(); g.globalAlpha = 1;
    g.strokeStyle = dk; g.lineWidth = 1; g.stroke();
    var fa = toScreen(cs2[0][0], cs2[0][1]), fb = toScreen(cs2[1][0], cs2[1][1]);
    g.strokeStyle = 'rgba(255,255,255,0.8)'; g.lineWidth = 2; g.beginPath(); g.moveTo(fa.x, fa.y); g.lineTo(fb.x, fb.y); g.stroke();
  }
  if (S.sel === u.id) { var cs3 = corners(p.x, p.y, f, Math.max(D.w, 4 / s) + 8 / s, Math.max(D.d, 3 / s) + 8 / s); poly(cs3); g.strokeStyle = COL.gold; g.lineWidth = 2.5; g.stroke(); }
}
function badgePos(u) {
  var p = dispPos(u), f = dispFace(u), D = unitDims(u), q = toScreen(p.x - Math.cos(f) * D.d / 2, p.y - Math.sin(f) * D.d / 2);
  var back = toScreen(p.x - Math.cos(f) * (D.d / 2 + 10), p.y - Math.sin(f) * (D.d / 2 + 10)), vx = back.x - q.x, vy = back.y - q.y, l = Math.sqrt(vx * vx + vy * vy) || 1;
  return { x: q.x + vx / l * 16, y: q.y + vy / l * 16 };
}
function glyph(c, type, x, y, r, color) {
  c.save(); c.translate(x, y); c.strokeStyle = color; c.fillStyle = color; c.lineWidth = Math.max(1.6, r * 0.16); c.lineCap = 'round'; c.lineJoin = 'round';
  var k = r * 0.55;
  if (type === 'spear') { c.beginPath(); c.moveTo(0, k); c.lineTo(0, -k * 0.6); c.stroke(); c.beginPath(); c.moveTo(-k * 0.38, -k * 0.35); c.lineTo(0, -k * 1.05); c.lineTo(k * 0.38, -k * 0.35); c.closePath(); c.fill(); }
  else if (type === 'sword') { c.beginPath(); c.moveTo(-k * 0.75, -k * 0.75); c.lineTo(k * 0.75, k * 0.75); c.moveTo(k * 0.75, -k * 0.75); c.lineTo(-k * 0.75, k * 0.75); c.stroke(); }
  else if (type === 'archer') { c.beginPath(); c.arc(-k * 0.35, 0, k * 0.95, -1.15, 1.15); c.stroke(); c.beginPath(); c.moveTo(k * 0.05, -k * 0.86); c.lineTo(k * 0.05, k * 0.86); c.moveTo(-k * 0.6, 0); c.lineTo(k * 0.9, 0); c.stroke(); }
  else if (type === 'cav') { c.beginPath(); c.moveTo(-k * 0.85, k * 0.85); c.lineTo(k * 0.85, -k * 0.85); c.stroke(); c.beginPath(); c.arc(k * 0.55, -k * 0.55, k * 0.28, 0, 6.3); c.fill(); }
  else { c.beginPath(); for (var i = 0; i < 10; i++) { var a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? k * 0.42 : k * 0.95; c.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); } c.closePath(); c.fill(); }
  c.restore();
}
function drawBadge(u) {
  var q = badgePos(u); if (q.x < -30 || q.y < -30 || q.x > S.cw + 30 || q.y > S.ch + 30) return;
  var col = u.side === 'blue' ? COL.blue : COL.red, rout = u.state === 'rout', mine = u.side === S.side || S.god, r = 10;
  g.globalAlpha = rout ? 0.6 : 1;
  g.fillStyle = '#f4efe1'; g.beginPath(); g.arc(q.x, q.y, r, 0, 6.3); g.fill();
  g.strokeStyle = S.sel === u.id ? COL.gold : col; g.lineWidth = S.sel === u.id ? 3 : 2; g.stroke();
  glyph(g, u.type, q.x, q.y, r, col);
  if (rout) { g.fillStyle = COL.red; g.font = '700 12px sans-serif'; g.textAlign = 'center'; g.fillText('!', q.x + r + 3, q.y - r + 6); }
  // 兵の数(自分の部隊は士気の色)
  var bw = 22, frac2 = clamp(u.men / u.max, 0, 1);
  g.fillStyle = 'rgba(20,24,20,0.55)'; g.fillRect(q.x - bw / 2, q.y + r + 3, bw, 4);
  var mc = mine ? (u.morale > 40 ? '#5fbf6a' : u.morale > 18 ? '#e3b234' : '#e0573f') : '#e9e2cf';
  g.fillStyle = mc; g.fillRect(q.x - bw / 2, q.y + r + 3, bw * frac2, 4);
  if (u.eng > 0 && !rout) { var t = nowMs() / 200; g.strokeStyle = 'rgba(255,90,60,' + (0.5 + 0.4 * Math.sin(t)) + ')'; g.lineWidth = 2; g.beginPath(); g.arc(q.x, q.y, r + 4, 0, 6.3); g.stroke(); S.dirty = true; }
  if (mine && u.pending && !rout) { g.fillStyle = COL.gold; g.beginPath(); g.arc(q.x + r - 1, q.y - r + 1, 3.5, 0, 6.3); g.fill(); }
  g.globalAlpha = 1;
}
function drawOrder(u) {
  var o = u.pending || u.order, b = S.b; if (!o) return;
  var p = dispPos(u), from = toScreen(p.x, p.y), to = null, face = null;
  if (o.k === 'move') { to = toScreen(o.x, o.y); face = o.face; }
  else if (o.k === 'attack') { var t = K.getUnit(b, o.target); if (t && visible(t)) to = toScreen(dispPos(t).x, dispPos(t).y); }
  if (!to) return;
  g.save(); g.strokeStyle = u.pending ? 'rgba(227,178,52,0.6)' : o.k === 'attack' ? 'rgba(224,87,63,0.9)' : 'rgba(255,255,255,0.85)';
  g.setLineDash(u.pending ? [4, 5] : [7, 5]); g.lineWidth = 2; g.beginPath(); g.moveTo(from.x, from.y); g.lineTo(to.x, to.y); g.stroke(); g.setLineDash([]);
  if (o.k === 'move') { var D = unitDims(u); poly(corners(o.x, o.y, face == null ? Math.atan2(o.y - u.y, o.x - u.x) : face, D.w, D.d)); g.strokeStyle = 'rgba(255,255,255,0.7)'; g.lineWidth = 1.5; g.stroke(); }
  g.restore();
}
function drawGhost(ge) {
  var u = K.getUnit(S.b, ge.unit); if (!u) return;
  var D = unitDims(u), o = gestureOrder(ge, u), cs = corners(o.x, o.y, o.face, D.w, D.d);
  poly(cs); g.fillStyle = 'rgba(227,178,52,0.28)'; g.fill(); g.strokeStyle = COL.gold; g.lineWidth = 2; g.stroke();
  var a = toScreen(cs[0][0], cs[0][1]), c = toScreen(cs[1][0], cs[1][1]); g.lineWidth = 4; g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(c.x, c.y); g.stroke();
}
function drawFx() {
  var b = S.b, t = b.t + frac();
  (b.fx || []).forEach(function (f) {
    var age = t - f.t; if (age < 0 || age > 2) return;
    if (f.k === 'volley') {
      if (!S.god && f.side !== S.side && !visibleAt(f.x, f.y) && !visibleAt(f.x2, f.y2)) return;
      var a = toScreen(f.x, f.y), c = toScreen(f.x2, f.y2), k = clamp(age / 1.2, 0, 1);
      g.strokeStyle = 'rgba(40,30,20,' + (0.6 * (1 - k)) + ')'; g.lineWidth = 1;
      for (var i = 0; i < 7; i++) {
        var j = (i - 3) * 6 * S.view.s, mx = a.x + (c.x - a.x) * k, my = a.y + (c.y - a.y) * k;
        var dx = (c.x - a.x), dy = (c.y - a.y), l = Math.sqrt(dx * dx + dy * dy) || 1, ux = dx / l, uy = dy / l;
        g.beginPath(); g.moveTo(mx - ux * 8 - uy * j, my - uy * 8 + ux * j); g.lineTo(mx - uy * j, my + ux * j); g.stroke();
      }
      S.dirty = true;
    } else if (f.k === 'clash') {
      if (!S.god && !visibleAt(f.x, f.y)) return;
      var q = toScreen(f.x, f.y), al = 1 - age / 2;
      g.fillStyle = 'rgba(255,235,170,' + al + ')'; g.fillRect(q.x - 1.5, q.y - 1.5, 3, 3);
      S.dirty = true;
    }
  });
}
function visibleAt(x, y) { return S.b.units.some(function (u) { return u.state !== 'gone' && visible(u) && Math.abs(u.x - x) < 120 && Math.abs(u.y - y) < 120; }); }
function drawMsgs() {
  var b = S.b; if (!b.msgs) return;
  b.msgs.forEach(function (m) {
    if (!S.god && m.side !== S.side) return;
    if (m.slow != null) return;
    var u = K.getUnit(b, m.to), q = toScreen(m.x, m.y);
    if (u) { var t = toScreen(u.x, u.y); g.strokeStyle = 'rgba(227,178,52,0.35)'; g.setLineDash([2, 4]); g.lineWidth = 1; g.beginPath(); g.moveTo(q.x, q.y); g.lineTo(t.x, t.y); g.stroke(); g.setLineDash([]); }
    g.fillStyle = COL.gold; g.strokeStyle = COL.ink; g.lineWidth = 1; g.beginPath(); g.arc(q.x, q.y, 3.5, 0, 6.3); g.fill(); g.stroke();
  });
}
function drawScale() {
  var s = S.view.s, m = s > 2 ? 50 : s > 0.8 ? 100 : 250, l = m * s;
  g.fillStyle = 'rgba(255,255,255,0.85)'; g.fillRect(14, S.ch - 20, l, 3);
  g.font = '11px sans-serif'; g.textAlign = 'left'; g.fillText(m + 'm', 20 + l, S.ch - 15);
}

/* --- 上の帯・札・記録 --- */
function renderBar() {
  var b = S.b; if (!b) return;
  $('clock').textContent = K.clockText(b.t);
  $('phase').textContent = b.phase === 'deploy' ? '布陣' : b.phase === 'battle' ? '戦闘中' : '終わり';
  $('playBtn').textContent = S.running ? '❚❚' : '▶';
  $('playBtn').setAttribute('aria-label', S.running ? '止める' : '進める');
  $('playBtn').disabled = b.phase !== 'battle';
  Array.prototype.forEach.call(document.querySelectorAll('[data-speed]'), function (x) { x.setAttribute('aria-pressed', String(+x.dataset.speed === S.speed)); });
  var dep = b.phase === 'deploy' && S.mode !== 'lab';
  $('deployBar').classList.toggle('open', dep);
  if (dep) {
    var mine = b.ready[S.side], theirs = b.ready[K.other(S.side)] || b.ai[K.other(S.side)];
    $('deployText').textContent = mine ? (theirs ? '始まります' : '相手の布陣を待っています') : '布陣:部隊をドラッグして並べる';
    $('startBtn').textContent = mine ? '取り消す' : (S.mode === 'net' ? '準備完了' : '開戦');
  }
  renderNetBadge();
}
var STATE_TEXT = { front: '交戦中', flank: '交戦中・側面!', rear: '交戦中・背後!' };
function stateChip(u) {
  if (u.state === 'rout') return '<span class="chip bad">潰走</span>';
  if (u.state === 'gone') return '<span class="chip">いない</span>';
  if (u.eng > 0) return '<span class="chip bad">' + STATE_TEXT[u.engSide || 'front'] + '</span>';
  if (u.pending && (u.side === S.side || S.god)) return '<span class="chip go">伝令を待つ</span>';
  if (u.order && u.order.k === 'attack') return '<span class="chip go">攻撃に向かう</span>';
  if (u.order && u.order.k === 'move') return '<span class="chip go">' + (u.run ? '走って移動' : '移動中') + '</span>';
  return '<span class="chip">待機</span>';
}
function bar(v, color) { return '<div class="bar"><i style="width:' + Math.round(clamp(v, 0, 1) * 100) + '%;background:' + color + '"></i></div>'; }
function renderCard() {
  var el = $('card'), b = S.b, u = S.sel ? K.getUnit(b, S.sel) : null;
  if (!u || u.state === 'gone' || !visible(u)) { if (S.sel && (!u || u.state === 'gone' || !visible(u))) S.sel = null; el.classList.remove('open'); return; }
  var T = K.TYPES[u.type], mine = u.side === S.side && S.mode !== 'lab', know = mine || S.god;
  var html = '<div class="cHead"><canvas id="cGlyph" width="80" height="80"></canvas><div><div class="cName">' + esc(u.name) + '</div><div style="font-size:12px;color:var(--pencil)">' + T.name + (u.side !== S.side && !S.god ? '・敵' : '') + '</div></div>' + stateChip(u) + '<button class="cClose" data-act="close" aria-label="閉じる">×</button></div>';
  if (know) {
    var mc = u.morale > 40 ? '#4caf5a' : u.morale > 18 ? '#d9a52b' : '#d24a33';
    html += '<div class="bars"><span>兵 ' + Math.round(u.men) + '</span>' + bar(u.men / u.max, '#4a5a4e') + '<span>士気</span>' + bar(u.morale / T.mor, mc) +
      '<span>隊列</span>' + bar(u.coh, '#6d8fc6') + '<span>疲れ</span>' + bar(u.fat, '#b0703a') + '</div>';
    if (T.range) html += '<div class="hint" style="margin:-2px 0 8px">矢 ' + u.ammo + ' / ' + T.ammo + '</div>';
  } else html += '<div class="bars" style="grid-template-columns:auto 1fr"><span>兵 約' + (Math.round(u.men / 50) * 50 || 50) + '</span>' + bar(u.men / u.max, '#8a8270') + '</div>';
  if (mine && u.state === 'ok') {
    var r0 = T.ranks, rk = u.ranks;
    html += '<div class="acts">' +
      '<span class="seg"><button data-act="walk" aria-pressed="' + !S.run + '">歩く</button><button data-act="runO" aria-pressed="' + S.run + '">走る</button></span>' +
      (b.phase === 'battle' ? '<button class="btn" data-act="halt">止まる</button><button class="btn" data-act="back">退く</button>' : '') +
      '<span class="seg" title="隊形"><button data-act="form" data-v="' + Math.max(2, Math.round(r0 / 2)) + '" aria-pressed="' + (rk < r0) + '">薄く</button><button data-act="form" data-v="' + r0 + '" aria-pressed="' + (rk === r0) + '">並</button><button data-act="form" data-v="' + Math.min(24, r0 * 2) + '" aria-pressed="' + (rk > r0) + '">厚く</button></span>' +
      '</div><div class="hint">' + (b.phase === 'deploy' ? '部隊をドラッグで移動/地面をドラッグで置き場所と向き' : '地面をドラッグ=行き先と向き/敵をタップ=攻撃' + (b.couriers && u.type !== 'gen' ? '(伝令で届く)' : '')) + '</div>';
  }
  el.innerHTML = html; el.classList.add('open');
  var gc = $('cGlyph').getContext('2d'); gc.clearRect(0, 0, 80, 80); gc.fillStyle = '#f4efe1'; gc.beginPath(); gc.arc(40, 40, 34, 0, 6.3); gc.fill();
  gc.strokeStyle = u.side === 'blue' ? COL.blue : COL.red; gc.lineWidth = 5; gc.stroke(); glyph(gc, u.type, 40, 40, 34, u.side === 'blue' ? COL.blue : COL.red);
}
function onCard(e) {
  var x = e.target.closest('button'); if (!x) return;
  var u = S.sel ? K.getUnit(S.b, S.sel) : null, act = x.dataset.act; if (!act) return;
  if (act === 'close') { select(null); return; }
  if (!u) return;
  if (act === 'walk' || act === 'runO') {
    S.run = act === 'runO';
    var o = u.pending || u.order; if (o && (o.k === 'move' || o.k === 'attack')) { var o2 = {}; for (var k in o) o2[k] = o[k]; o2.run = S.run; issue(u, o2); }
  }
  if (act === 'halt') issue(u, { k: 'halt' });
  if (act === 'back') { var fwd = u.side === 'blue' ? 1 : -1; issue(u, { k: 'move', x: u.x, y: u.y + fwd * 150, face: u.face, run: S.run }); }
  if (act === 'form') issue(u, { k: 'form', ranks: +x.dataset.v });
  renderCard(); S.dirty = true;
}
function renderLog() {
  if (!$('logBox').classList.contains('open')) return;
  var b = S.b, prev = null, items = b.log.filter(function (l) { var dup = prev && prev.text === l.text && prev.t === l.t; prev = l; return (S.god || l.side === S.side) && !(S.god && dup); }).slice(-200).reverse();
  $('logList').innerHTML = items.length ? items.map(function (l) {
    return '<li class="' + l.kind + '"><time>' + K.clockText(l.t) + '</time><span>' + (S.god ? '<i class="sd" style="background:' + (l.side === 'blue' ? COL.blue : COL.red) + '"></i>' : '') + esc(l.text) + '</span></li>';
  }).join('') : '<li><time></time><span>まだ何も起きていません</span></li>';
}
var TOAST_KINDS = { rout: 'bad', lost: 'bad', win: 'good', warn: '', start: '', end: '' };
function drainLog() {
  var b = S.b, last = null;
  b.log.forEach(function (l) { if (l.seq > S.logSeq) { if ((S.god ? l.side === 'blue' : l.side === S.side) && TOAST_KINDS[l.kind] != null) last = l; } });
  if (b.log.length) S.logSeq = b.log[b.log.length - 1].seq;
  if (last && !(S.god && last.kind === 'warn')) toast(last.text, TOAST_KINDS[last.kind]);
  renderLog();
}
var toastT = null;
function toast(text, kind) { var t = $('toast'); t.textContent = text; t.className = 'show' + (kind ? ' ' + kind : ''); clearTimeout(toastT); toastT = setTimeout(function () { t.className = ''; }, 2600); }
function showResult() {
  var r = S.b.result; if (!r) return;
  S.resultShown = true; setRunning(false, true);
  var me = S.god ? 'blue' : S.side, op = K.other(me);
  var title = !r.winner ? '引き分け' : S.god ? (r.winner === 'blue' ? '青の勝ち' : '赤の勝ち') : r.winner === me ? '勝利' : '敗北';
  $('resTtl').textContent = title;
  $('resTtl').style.color = !r.winner ? 'var(--ink)' : (S.god ? (r.winner === 'blue' ? COL.blue : COL.red) : r.winner === me ? '#2f7a4a' : COL.red);
  $('resSub').textContent = (r.how === 'night' ? '日が暮れて、両軍は兵を引いた' : '敵の軍が崩れ去った') + '(' + Math.round(r.t / 60) + '分の戦い)';
  $('resA').textContent = S.god ? '青' : '味方'; $('resB').textContent = S.god ? '赤' : '敵';
  var A = r.sides[me], B = r.sides[op], row = function (name, a, c) { return '<tr><th>' + name + '</th><td>' + a + '</td><td>' + c + '</td></tr>'; };
  $('resBody').innerHTML = row('はじめの兵', A.start, B.start) + row('死傷', A.dead + (A.chase ? '<small style="font-weight:400;color:var(--pencil)">(追い討ち' + A.chase + ')</small>' : ''), B.dead + (B.chase ? '<small style="font-weight:400;color:var(--pencil)">(追い討ち' + B.chase + ')</small>' : '')) + row('逃げ散った', A.fled, B.fled) + row('戦場に残った', A.left, B.left);
  var host = Net.mode !== 'guest';
  $('resSame').hidden = !host; $('resNew').hidden = !host;
  $('resultDlg').classList.add('open');
}

/* --- 命令 --- */
function issue(u, o) {
  if (Net.mode === 'guest') {
    netSend({ t: 'act', a: 'order', id: u.id, o: o });
    if (S.b.phase === 'deploy') K.giveOrder(S.b, S.side, u.id, o); // 手元でもすぐ動かす(本物は親)
    else if (o.k !== 'form') u.pending = o;
    S.dirty = true; return;
  }
  K.giveOrder(S.b, S.side, u.id, o); netForce(); S.dirty = true;
}
function select(id) { S.sel = id; renderCard(); S.dirty = true; }
function gestureOrder(ge, u) {
  var a = ge.a, c = ge.c, dx = c.x - a.x, dy = c.y - a.y, len = Math.sqrt(dx * dx + dy * dy) * S.view.s;
  var face = len > 14 ? Math.atan2(dy, dx) : (Math.sqrt((a.x - u.x) * (a.x - u.x) + (a.y - u.y) * (a.y - u.y)) > 40 ? Math.atan2(a.y - u.y, a.x - u.x) : u.face);
  return { k: 'move', x: a.x, y: a.y, face: face, run: S.run };
}
function hitUnit(sx, sy) {
  var b = S.b, w = toWorld(sx, sy), best = null, bd = 1e9;
  b.units.forEach(function (u) {
    if (u.state === 'gone' || !visible(u)) return;
    var bp = badgePos(u), db = Math.hypot(bp.x - sx, bp.y - sy);
    var inside = K.contains(u, w.x, w.y, 6 / S.view.s);
    var d = inside ? 0 : db < 14 ? db : 1e9;
    if (d < bd) { bd = d; best = u; }
  });
  return best;
}
function canCommand(u) { return u && u.side === S.side && S.mode !== 'lab' && u.state === 'ok' && S.b.phase !== 'end'; }

/* --- 指とマウス --- */
function pos(e) { var r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
function onDown(e) {
  canvas.setPointerCapture(e.pointerId);
  var p = pos(e); S.ptrs[e.pointerId] = p;
  var ids = Object.keys(S.ptrs);
  if (ids.length === 2) { var a = S.ptrs[ids[0]], c = S.ptrs[ids[1]]; S.gesture = { kind: 'pinch', d: Math.hypot(a.x - c.x, a.y - c.y), mx: (a.x + c.x) / 2, my: (a.y + c.y) / 2 }; return; }
  if (ids.length > 2) return;
  if (e.button === 1 || e.button === 2) { S.gesture = { kind: 'pan', x: p.x, y: p.y }; return; }
  var b = S.b, hit = hitUnit(p.x, p.y), su = S.sel ? K.getUnit(b, S.sel) : null;
  if (hit && b.phase === 'deploy' && canCommand(hit)) { select(hit.id); S.gesture = { kind: 'drag', unit: hit.id, sx: p.x, sy: p.y, moved: false }; return; }
  if (hit) { S.gesture = { kind: 'tap', unit: hit.id, sx: p.x, sy: p.y }; return; }
  if (canCommand(su)) { var w = toWorld(p.x, p.y); S.gesture = { kind: 'order', unit: su.id, a: w, c: w, sx: p.x, sy: p.y, moved: false }; return; }
  S.gesture = { kind: 'pan', x: p.x, y: p.y, sx: p.x, sy: p.y };
}
function onMove(e) {
  if (!S.ptrs[e.pointerId]) return;
  var p = pos(e); S.ptrs[e.pointerId] = p;
  var ge = S.gesture; if (!ge) return;
  if (ge.kind === 'pinch') {
    var ids = Object.keys(S.ptrs); if (ids.length < 2) return;
    var a = S.ptrs[ids[0]], c = S.ptrs[ids[1]], d = Math.hypot(a.x - c.x, a.y - c.y), mx = (a.x + c.x) / 2, my = (a.y + c.y) / 2;
    S.view.ox += mx - ge.mx; S.view.oy += my - ge.my; zoomAt(d / Math.max(1, ge.d), mx, my);
    ge.d = d; ge.mx = mx; ge.my = my; return;
  }
  if (ge.kind === 'pan') { S.view.ox += p.x - ge.x; S.view.oy += p.y - ge.y; ge.x = p.x; ge.y = p.y; S.dirty = true; return; }
  if (ge.kind === 'drag') {
    if (Math.hypot(p.x - ge.sx, p.y - ge.sy) > 4) ge.moved = true;
    if (ge.moved) { var u = K.getUnit(S.b, ge.unit), w = toWorld(p.x, p.y); issue(u, { k: 'move', x: w.x, y: w.y, face: u.face }); }
    return;
  }
  if (ge.kind === 'order') { ge.c = toWorld(p.x, p.y); if (Math.hypot(p.x - ge.sx, p.y - ge.sy) > 4) ge.moved = true; S.dirty = true; return; }
  if (ge.kind === 'tap' && Math.hypot(p.x - ge.sx, p.y - ge.sy) > 8) { S.gesture = { kind: 'pan', x: p.x, y: p.y }; }
}
function onUp(e) {
  var p = S.ptrs[e.pointerId]; delete S.ptrs[e.pointerId];
  var ge = S.gesture; if (!ge) return;
  if (ge.kind === 'pinch') { if (Object.keys(S.ptrs).length < 2) S.gesture = null; return; }
  S.gesture = null;
  var b = S.b;
  if (ge.kind === 'tap') {
    var u = K.getUnit(b, ge.unit), su = S.sel ? K.getUnit(b, S.sel) : null;
    if (su && canCommand(su) && u.side !== su.side && b.phase === 'battle') { issue(su, { k: 'attack', target: u.id, run: S.run }); toast(su.name + 'に攻撃を命じた'); renderCard(); return; }
    select(S.sel === u.id && !canCommand(u) ? null : u.id); return;
  }
  if (ge.kind === 'order') {
    var su2 = K.getUnit(b, ge.unit); if (!su2) return;
    if (p) ge.c = toWorld(p.x, p.y);
    issue(su2, gestureOrder(ge, su2)); renderCard(); return;
  }
  if (ge.kind === 'pan' && Math.hypot((ge.sx || 0) - ge.x, (ge.sy || 0) - ge.y) < 6 && ge.sx != null) select(null);
}

/* --- 進める --- */
function setRunning(v, quiet) {
  if (Net.mode === 'guest') { if (!quiet) netSend({ t: 'act', a: 'run', v: !!v }); return; }
  if (v && S.b.phase !== 'battle') return;
  S.running = !!v; if (S.clock) { S.clock.speed = v ? S.speed : 0; S.clock.last = null; }
  renderBar(); S.dirty = true; netForce();
}
function setSpeed(v) {
  if (Net.mode === 'guest') { netSend({ t: 'act', a: 'speed', v: v }); return; }
  S.speed = v; if (S.running && S.clock) S.clock.speed = v; renderBar(); netForce();
}
function startOrReady() {
  var b = S.b; if (b.phase !== 'deploy') return;
  var v = !b.ready[S.side];
  if (Net.mode === 'guest') { netSend({ t: 'act', a: 'ready', v: v }); b.ready[S.side] = v; renderBar(); return; }
  K.setReady(b, S.side, v); afterReady();
}
function afterReady() {
  var b = S.b; netForce();
  if (b.phase === 'battle') { setRunning(true); toast('戦いが始まった'); }
  renderBar();
}
function newBattle(seed) {
  if (Net.mode === 'guest') return;
  S.seed = seed;
  var guest = Net.mode === 'host' && Object.keys(Net.guests).length > 0;
  S.b = K.createBattle({ seed: seed, aiBlue: S.mode === 'lab', aiRed: S.mode === 'lab' || S.mode === 'cpu' || (S.mode === 'net' && !guest && Net.mode !== 'host'), couriers: couriersOn() });
  if (Net.mode === 'host') S.b.ai.red = !guest;
  S.clock = new K.Clock(S.b); S.clock.onStep = function () {};
  S.running = false; S.sel = null; S.terrain = null; S.logSeq = 0; S.resultShown = false;
  $('resultDlg').classList.remove('open');
  if (S.mode === 'lab') K.setReady(S.b, 'blue', true);
  fit(); renderAll(); netForce();
}
function renderAll() { renderBar(); renderCard(); renderLog(); S.dirty = true; }

var lastUi = 0;
function frame(now) {
  var n = S.clock ? S.clock.advance(now) : 0;
  if (n > 0) {
    drainLog();
    if (now - lastUi > 300) { lastUi = now; renderBar(); if (S.sel) renderCard(); }
    S.dirty = true;
  }
  if (S.b && S.b.result && !S.resultShown) { drainLog(); renderBar(); showResult(); }
  netPump(now);
  if (S.dirty) draw();
  requestAnimationFrame(frame);
}

/*NET*/

/* --- つなぐ --- */
function bind() {
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', function (e) { delete S.ptrs[e.pointerId]; S.gesture = null; });
  canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  canvas.addEventListener('wheel', function (e) { e.preventDefault(); zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.offsetX, e.offsetY); }, { passive: false });
  $('playBtn').onclick = function () { setRunning(!S.running); };
  Array.prototype.forEach.call(document.querySelectorAll('[data-speed]'), function (x) { x.onclick = function () { setSpeed(+x.dataset.speed); }; });
  $('card').addEventListener('click', onCard);
  $('startBtn').onclick = startOrReady;
  $('logBtn').onclick = function () { $('logBox').classList.toggle('open'); renderLog(); };
  $('logClose').onclick = function () { $('logBox').classList.remove('open'); };
  $('setBtn').onclick = function () { $('courierOn').checked = couriersOn(); var guest = Net.mode === 'guest'; $('newBtn').disabled = guest; $('courierOn').disabled = guest; $('hostOnly').hidden = !guest; $('verNote').textContent = '開いている版:' + K.VERSION + '・' + BUILD; $('setDlg').classList.add('open'); };
  $('setClose').onclick = function () { $('setDlg').classList.remove('open'); };
  $('courierOn').onchange = function () { lsPut('ks-courier', $('courierOn').checked ? '1' : '0'); toast('次の戦いから' + ($('courierOn').checked ? '伝令で届けます' : 'すぐ届きます')); };
  $('newBtn').onclick = function () { $('setDlg').classList.remove('open'); newBattle(Math.floor(Math.random() * 1e6) + 1); toast('新しい戦場'); };
  $('reMode').onclick = function () { if (Net.tx) Net.tx.leave(); try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {} location.reload(); };
  $('resLook').onclick = function () { $('resultDlg').classList.remove('open'); };
  $('resSame').onclick = function () { newBattle(S.seed); };
  $('resNew').onclick = function () { newBattle(Math.floor(Math.random() * 1e6) + 1); };
  window.addEventListener('resize', function () { layout(); });
  document.addEventListener('keydown', function (e) {
    if (e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
    if (e.key === ' ') { e.preventDefault(); setRunning(!S.running); }
    if (e.key === 'Escape') { select(null); document.querySelectorAll('.dlg.open').forEach(function (d) { if (d.id !== 'modeDlg') d.classList.remove('open'); }); }
  });
  bindNet();
}
layout();
bind();
boot();
requestAnimationFrame(frame);
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(function () {});
window.__game = { K: K, S: S, get b() { return S.b; }, net: function () { return Net; }, newBattle: newBattle, setRunning: setRunning, setSpeed: setSpeed, issue: issue, select: select, startOrReady: startOrReady, toScreen: toScreen, draw: draw };
})();
