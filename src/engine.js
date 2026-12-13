/* ===== 会戦の決まり(画面に依存しない) =====
   単位:距離はm、時間は秒(1歩=1秒)。向き f はラジアンで、前の方向は (cos f, sin f)。
   青は南(下)から北へ、赤は北(上)から南へ向いて始まる。 */
(function (root) {
'use strict';

var VERSION = '会戦 0.1';
var W = 2400, H = 1600;          // 戦場の広さ(m)
var CELL = 20, GW = W / CELL, GH = H / CELL;
var DEPLOY = 420;                // 布陣できる帯の奥行き(m)
var MSG_SPEED = 9;               // 伝令の速さ(m/秒)
var MSG_NEAR = 70;               // これより近い部隊には声で届く
var END_TIME = 10 * 3600;        // 日没まで(秒)
var START_CLOCK = 8 * 3600;      // 開戦の時刻(8時)

var TYPES = {
  //       兵数   列の数  横の間隔 縦の間隔 歩き 走り  白兵  守り  対騎兵 突撃  士気 戦う列
  gen:    { name: '本陣', men: 120, ranks: 3, sp: 2.4, dp: 3.0, walk: 2.6, run: 6.0, melee: 1.1, def: 1.2, vsCav: 1.0, charge: 1.2, mor: 90, fight: 2, turn: 0.30 },
  spear:  { name: '槍兵', men: 800, ranks: 8, sp: 1.0, dp: 1.1, walk: 1.0, run: 2.0, melee: 0.9, def: 1.15, vsCav: 2.4, charge: 0.3, mor: 68, fight: 3, turn: 0.07 },
  sword:  { name: '剣兵', men: 600, ranks: 6, sp: 1.1, dp: 1.2, walk: 1.1, run: 2.5, melee: 1.3, def: 0.95, vsCav: 1.0, charge: 0.6, mor: 70, fight: 2, turn: 0.09 },
  archer: { name: '弓兵', men: 400, ranks: 4, sp: 1.6, dp: 1.6, walk: 1.2, run: 2.7, melee: 0.45, def: 0.6, vsCav: 0.5, charge: 0.1, mor: 55, fight: 1, turn: 0.12, range: 170, ammo: 28, reload: 9 },
  cav:    { name: '騎兵', men: 300, ranks: 3, sp: 2.2, dp: 3.0, walk: 2.8, run: 7.0, melee: 1.15, def: 1.0, vsCav: 1.0, charge: 3.0, mor: 74, fight: 2, turn: 0.25 }
};
var ARMY = ['gen', 'spear', 'spear', 'spear', 'spear', 'sword', 'sword', 'archer', 'archer', 'cav', 'cav'];
var BASE = 0.0006;               // 白兵戦で、戦っている兵1人が1秒に倒す数の基準

/* --- 乱数(同じ種なら同じ結果) --- */
function rng(seed) {
  var s = (seed >>> 0) || 1;
  return function () {
    s = (s + 0x6D2B79F5) >>> 0; var t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function dist(ax, ay, bx, by) { var dx = ax - bx, dy = ay - by; return Math.sqrt(dx * dx + dy * dy); }
function angDiff(a, b) { var d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; }

/* --- 地形:丘と森 --- */
function makeNoise(r, step) {
  var gw = Math.ceil(GW / step) + 2, gh = Math.ceil(GH / step) + 2, g = new Float32Array(gw * gh);
  for (var i = 0; i < g.length; i++) g[i] = r();
  return function (cx, cy) {
    var fx = cx / step, fy = cy / step, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
    tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
    var a = g[y0 * gw + x0], b = g[y0 * gw + x0 + 1], c = g[(y0 + 1) * gw + x0], d = g[(y0 + 1) * gw + x0 + 1];
    return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
  };
}
function genMap(seed) {
  var r = rng(seed * 7919 + 13), h = new Float32Array(GW * GH), f = new Uint8Array(GW * GH);
  var hills = [], nh = 3 + Math.floor(r() * 3);
  for (var k = 0; k < nh; k++) hills.push({ x: 150 + r() * (W - 300), y: 350 + r() * (H - 700), rad: 160 + r() * 300, ht: 8 + r() * 20 });
  var n1 = makeNoise(r, 9), n2 = makeNoise(r, 14);
  for (var cy = 0; cy < GH; cy++) for (var cx = 0; cx < GW; cx++) {
    var x = (cx + 0.5) * CELL, y = (cy + 0.5) * CELL, hh = n1(cx, cy) * 4;
    hills.forEach(function (q) { var dx = x - q.x, dy = y - q.y; hh += q.ht * Math.exp(-(dx * dx + dy * dy) / (2 * q.rad * q.rad)); });
    h[cy * GW + cx] = hh;
    var edge = Math.min(y, H - y), keep = edge < DEPLOY - 60 ? 0.25 : 0; // 布陣の帯は開けておく
    if (n2(cx, cy) - keep > 0.66) f[cy * GW + cx] = 1;
  }
  return { seed: seed, h: h, forest: f, hills: hills };
}
function cellIdx(x, y) { return clamp(Math.floor(y / CELL), 0, GH - 1) * GW + clamp(Math.floor(x / CELL), 0, GW - 1); }
function hAt(map, x, y) { return map.h[cellIdx(x, y)]; }
function forestAt(map, x, y) { return map.forest[cellIdx(x, y)] === 1; }

/* --- 部隊の形(向きのある長方形) --- */
function files(u) { return Math.max(1, Math.ceil(u.men / u.ranks)); }
function geom(u) {
  var T = TYPES[u.type], w = files(u) * T.sp, d = u.ranks * T.dp;
  var fx = Math.cos(u.face), fy = Math.sin(u.face);
  return { cx: u.x, cy: u.y, fx: fx, fy: fy, rx: -fy, ry: fx, hw: w / 2, hd: d / 2, w: w, d: d };
}
function overlap(A, B, m) {
  var axes = [[A.fx, A.fy], [A.rx, A.ry], [B.fx, B.fy], [B.rx, B.ry]], dx = B.cx - A.cx, dy = B.cy - A.cy;
  for (var i = 0; i < 4; i++) {
    var ax = axes[i][0], ay = axes[i][1];
    var ra = A.hw * Math.abs(A.rx * ax + A.ry * ay) + A.hd * Math.abs(A.fx * ax + A.fy * ay);
    var rb = B.hw * Math.abs(B.rx * ax + B.ry * ay) + B.hd * Math.abs(B.fx * ax + B.fy * ay);
    if (Math.abs(dx * ax + dy * ay) > ra + rb + m) return false;
  }
  return true;
}
function sideHit(G, x, y, A) {
  // (x,y) から来た相手(向き A)は、G のどの面にあたるか。
  // 向かい合っている相手は端でも正面。横幅の内側から来れば正面(後ろなら背面)、横の端より外から横向きに来れば側面
  var dx = x - G.cx, dy = y - G.cy, px = (dx * G.rx + dy * G.ry) / Math.max(1, G.hw), py = dx * G.fx + dy * G.fy;
  if (A) {
    var dot = A.fx * G.fx + A.fy * G.fy;
    if (py >= 0 && dot < -0.5) return 'front';
    if (py < 0 && dot > 0.5 && Math.abs(px) <= 1.3) return 'rear';
  }
  if (Math.abs(px) <= 1.05) return py >= 0 ? 'front' : 'rear';
  return 'flank';
}
function contains(u, x, y, pad) {
  var G = geom(u), dx = x - G.cx, dy = y - G.cy;
  return Math.abs(dx * G.rx + dy * G.ry) <= G.hw + (pad || 0) && Math.abs(dx * G.fx + dy * G.fy) <= G.hd + (pad || 0);
}

/* --- 戦いをつくる --- */
function unitName(side, type, n) {
  if (type === 'gen') return side === 'blue' ? '青の本陣' : '赤の本陣';
  return '第' + n + TYPES[type].name.charAt(0) + '隊';
}
function addUnit(b, side, type, x, y, face) {
  var T = TYPES[type], n = b.units.filter(function (u) { return u.side === side && u.type === type; }).length + 1;
  var u = {
    id: 'u' + (b.nextId++), side: side, type: type, name: unitName(side, type, n), men: T.men, max: T.men, ranks: T.ranks,
    x: x, y: y, px: x, py: y, face: face, pface: face, order: null, morale: T.mor, coh: 1, fat: 0, ammo: T.ammo || 0, reload: 0,
    state: 'ok', run: false, speed: 0, dead: 0, fled: 0, killed: 0, lastHit: -999, routAt: -1, calm: 0, eng: 0, engSide: null
  };
  b.units.push(u);
  return u;
}
function deployArmy(b, side, comp) {
  var blue = side === 'blue', y0 = blue ? H - 230 : 230, face = blue ? -Math.PI / 2 : Math.PI / 2, s = blue ? 1 : -1;
  var inf = comp.filter(function (t) { return t === 'spear' || t === 'sword'; }), arc = comp.filter(function (t) { return t === 'archer'; }), cav = comp.filter(function (t) { return t === 'cav'; });
  var gap = 18, widths = inf.map(function (t) { return Math.ceil(TYPES[t].men / TYPES[t].ranks) * TYPES[t].sp; });
  var total = widths.reduce(function (a, c) { return a + c + gap; }, -gap), x = W / 2 - total / 2;
  // 槍を真ん中寄り、剣を両端寄りに
  var order = inf.map(function (t, i) { return { t: t, w: widths[i] }; }).sort(function (a, c) { return (a.t === 'sword') - (c.t === 'sword'); });
  var mid = [], L = [], R = [];
  order.forEach(function (o, i) { (o.t === 'spear' ? mid : (L.length <= R.length ? L : R)).push(o); });
  var line = L.concat(mid, R.reverse());
  var lineL = x;
  line.forEach(function (o) { addUnit(b, side, o.t, x + o.w / 2, y0, face); x += o.w + gap; });
  var lineR = x - gap;
  arc.forEach(function (t, i) { var ax = W / 2 + (i - (arc.length - 1) / 2) * (total / (arc.length + 0.5)); addUnit(b, side, t, ax, y0 - s * 40, face); });
  cav.forEach(function (t, i) { var cx = i % 2 === 0 ? lineL - 90 : lineR + 90; addUnit(b, side, t, cx, y0 + s * 10, face); });
  if (comp.indexOf('gen') >= 0) addUnit(b, side, 'gen', W / 2, y0 + s * 120, face);
}
function createBattle(opts) {
  opts = opts || {};
  var seed = opts.seed || 1;
  var b = {
    version: VERSION, seed: seed, map: genMap(seed), t: 0, phase: 'deploy', units: [], msgs: [], log: [], logSeq: 0, nextId: 1,
    vis: { blue: {}, red: {} }, ai: { blue: !!opts.aiBlue, red: opts.aiRed !== false }, aiNext: { blue: 0, red: 6 },
    ready: { blue: false, red: false }, fx: [], result: null, couriers: opts.couriers !== false, start: { blue: 0, red: 0 }
  };
  deployArmy(b, 'blue', opts.blueArmy || ARMY);
  deployArmy(b, 'red', opts.redArmy || ARMY);
  b.units.forEach(function (u) { b.start[u.side] += u.men; });
  computeVision(b);
  return b;
}
function getUnit(b, id) { for (var i = 0; i < b.units.length; i++) if (b.units[i].id === id) return b.units[i]; return null; }
function general(b, side) { for (var i = 0; i < b.units.length; i++) { var u = b.units[i]; if (u.side === side && u.type === 'gen') return u; } return null; }
function genAlive(b, side) { var g = general(b, side); return g && g.state === 'ok' ? g : null; }
function other(side) { return side === 'blue' ? 'red' : 'blue'; }
function log(b, side, text, kind) {
  var e = { t: b.t, side: side, text: text, kind: kind || 'info', seq: (b.logSeq = (b.logSeq || 0) + 1) };
  b.log.push(e); if (b.log.length > 400) b.log.shift();
  return e;
}
function clockText(t) {
  var s = START_CLOCK + Math.floor(t), hh = Math.floor(s / 3600), mm = Math.floor(s / 60) % 60;
  return hh + ':' + (mm < 10 ? '0' : '') + mm;
}

/* --- 布陣(始まる前は、自分の帯の中なら自由に置ける) --- */
function inZone(side, y) { return side === 'blue' ? y >= H - DEPLOY : y <= DEPLOY; }
function deployUnit(b, side, id, x, y, face) {
  var u = getUnit(b, id);
  if (b.phase !== 'deploy' || !u || u.side !== side) return false;
  x = clamp(x, 20, W - 20); y = side === 'blue' ? clamp(y, H - DEPLOY + 10, H - 15) : clamp(y, 15, DEPLOY - 10);
  u.x = u.px = x; u.y = u.py = y; if (face != null) u.face = u.pface = face;
  computeVision(b);
  return true;
}
function setReady(b, side, v) {
  if (b.phase !== 'deploy') return;
  b.ready[side] = !!v;
  if ((b.ready.blue || b.ai.blue) && (b.ready.red || b.ai.red)) startBattle(b);
}
function startBattle(b) {
  b.phase = 'battle';
  log(b, 'blue', '戦いが始まった', 'start'); log(b, 'red', '戦いが始まった', 'start');
}

/* --- 命令と伝令 --- */
function sameOrder(a, c) {
  if (!a || !c || a.k !== c.k) return false;
  if (a.k === 'attack') return a.target === c.target && !!a.run === !!c.run;
  if (a.k === 'move') return dist(a.x, a.y, c.x, c.y) < 30 && Math.abs(angDiff(a.face || 0, c.face || 0)) < 0.3 && !!a.run === !!c.run;
  if (a.k === 'form') return a.ranks === c.ranks;
  return true;
}
function giveOrder(b, side, id, order) {
  // 本陣から伝令が走って届ける(近い部隊には声で届く)。布陣中はすぐ届く
  var u = getUnit(b, id);
  if (!u || u.side !== side || u.state === 'gone' || !order) return false;
  if (order.k === 'move') { order.x = clamp(order.x, 10, W - 10); order.y = clamp(order.y, 10, H - 10); }
  if (b.phase === 'deploy') {
    if (order.k === 'form') { applyOrder(b, u, order); return true; }
    if (order.k === 'move') return deployUnit(b, side, id, order.x, order.y, order.face);
    return false;
  }
  if (b.phase !== 'battle') return false;
  if (sameOrder(u.order, order) || (u.pending && sameOrder(u.pending, order))) return true;
  var g = genAlive(b, side);
  if (!b.couriers || u.type === 'gen' || (g && dist(g.x, g.y, u.x, u.y) < MSG_NEAR)) { applyOrder(b, u, order); return true; }
  b.msgs = b.msgs.filter(function (m) { return !(m.to === u.id && m.side === side); }); // 古い伝令は追い越される
  u.pending = order;
  if (!g) { b.msgs.push({ id: 'm' + (b.nextId++), side: side, to: u.id, order: order, x: u.x, y: u.y, slow: b.t + 45, alive: true }); return true; } // 本陣がない:届くのに手間取る
  b.msgs.push({ id: 'm' + (b.nextId++), side: side, to: u.id, order: order, x: g.x, y: g.y, alive: true });
  return true;
}
function applyOrder(b, u, o) {
  u.pending = null;
  if (o.k === 'form') {
    var rk = clamp(o.ranks | 0, 2, 24);
    if (rk !== u.ranks) { u.ranks = rk; if (b.phase === 'battle') u.coh = Math.max(0.2, u.coh - 0.15); }
    return;
  }
  if (o.k === 'halt') { u.order = null; u.run = false; return; }
  u.order = o; u.run = !!o.run;
}
function moveMsgs(b) {
  b.msgs.forEach(function (m) {
    if (!m.alive) return;
    var u = getUnit(b, m.to);
    if (!u || u.state === 'gone') { m.alive = false; return; }
    if (m.slow != null) { if (b.t >= m.slow) { applyOrder(b, u, m.order); m.alive = false; } return; }
    var d = dist(m.x, m.y, u.x, u.y);
    if (d <= MSG_SPEED + 4 || contains(u, m.x, m.y, 12)) { if (u.state === 'ok') applyOrder(b, u, m.order); else u.pending = null; m.alive = false; return; }
    m.x += (u.x - m.x) / d * MSG_SPEED; m.y += (u.y - m.y) / d * MSG_SPEED;
    if (contains(u, m.x, m.y, 40)) return; // 届け先のすぐそばまで来ていれば、討たれずに届く
    // 敵の近くを通ると、伝令は討たれる(組み合っている敵は伝令に構っていられない)
    for (var i = 0; i < b.units.length; i++) {
      var e = b.units[i];
      if (e.side !== m.side && e.state === 'ok' && e.eng === 0 && contains(e, m.x, m.y, 20)) {
        m.alive = false; u.pending = null;
        log(b, m.side, u.name + 'への伝令が討たれた', 'warn');
        return;
      }
    }
  });
  b.msgs = b.msgs.filter(function (m) { return m.alive; });
}

/* --- 見える・見えない --- */
function computeVision(b) {
  ['blue', 'red'].forEach(function (side) {
    var own = b.units.filter(function (u) { return u.side === side && u.state !== 'gone'; }), vis = {};
    b.units.forEach(function (e) {
      if (e.side === side || e.state === 'gone') return;
      if (!forestAt(b.map, e.x, e.y) || e.eng > 0 || b.t - (e.firedAt || -99) < 10) { vis[e.id] = true; return; } // 開けた所は見える。撃てば居場所が分かる
      for (var i = 0; i < own.length; i++) if (dist(own[i].x, own[i].y, e.x, e.y) < 130) { vis[e.id] = true; return; }
    });
    b.vis[side] = vis;
  });
}

/* --- 動く --- */
function speedOf(b, u) {
  var T = TYPES[u.type], s = (u.run ? T.run : T.walk) * (1 - 0.4 * u.fat) * (0.7 + 0.3 * u.coh);
  if (forestAt(b.map, u.x, u.y)) s *= u.type === 'cav' || u.type === 'gen' ? 0.35 : 0.55;
  return s;
}
function moveUnits(b) {
  b.units.forEach(function (u) {
    u.px = u.x; u.py = u.y; u.pface = u.face; u.speed = 0;
    if (u.state === 'gone') return;
    var T = TYPES[u.type];
    if (u.state === 'rout') { flee(b, u); return; }
    if (u.eng > 0) { u.calm = 0; return; } // 組み合っている間は動けない
    var o = u.order, gx = null, gy = null, wantFace = null, stopAt = 2;
    if (o && o.k === 'move') { gx = o.x; gy = o.y; wantFace = o.face; }
    else if (o && o.k === 'attack') {
      var t = getUnit(b, o.target);
      if (!t || t.state === 'gone' || (t.state === 'rout' && u.type !== 'cav') || !b.vis[u.side][t.id]) { u.order = null; u.run = false; }
      else {
        gx = t.x; gy = t.y; stopAt = 0;
        // 相手の正面側にいるなら、正面に平行に並ぶように寄せる(端から回り込むなら、そのまま突っ込む)
        var Gt = geom(t), rx = u.x - t.x, ry = u.y - t.y, lat = rx * Gt.rx + ry * Gt.ry, ahead = rx * Gt.fx + ry * Gt.fy;
        if (ahead > Gt.hd && Math.abs(lat) < Gt.hw + 30) {
          var l2 = clamp(lat, -Gt.hw * 0.6, Gt.hw * 0.6), my = geom(u);
          gx = t.x + Gt.fx * (Gt.hd + my.hd) + Gt.rx * l2; gy = t.y + Gt.fy * (Gt.hd + my.hd) + Gt.ry * l2;
          if (dist(u.x, u.y, gx, gy) < 70) wantFace = t.face + Math.PI;
        }
      }
    }
    if (gx === null) { u.calm++; if (u.order && u.order.k === 'move' && u.order.face != null) turnTo(u, u.order.face, T.turn); return; }
    var d = dist(u.x, u.y, gx, gy);
    if (d <= stopAt + 1) { u.x = gx; u.y = gy; if (o.k === 'move') { if (wantFace == null) u.order = null; else { turnTo(u, wantFace, T.turn); if (Math.abs(angDiff(u.face, wantFace)) < 0.05) { u.order = null; u.run = false; } } } return; }
    var dir = Math.atan2(gy - u.y, gx - u.x), sp = speedOf(b, u);
    if (d > 30 || (o.k === 'attack' && wantFace == null)) {
      // 前へ進む:向きを変えながら(向きの差が大きいと足が鈍る)
      turnTo(u, dir, T.turn);
      var off = Math.abs(angDiff(u.face, dir)), k = off > 1.2 ? 0.1 : off > 0.5 ? 0.45 : 1;
      var step = Math.min(d, sp * k);
      var nx = u.x + Math.cos(dir) * step, ny = u.y + Math.sin(dir) * step;
      var slope = (hAt(b.map, nx, ny) - hAt(b.map, u.x, u.y)) / Math.max(1, step);
      step *= clamp(1 - slope * 5, 0.55, 1.15);
      u.x += Math.cos(dir) * step; u.y += Math.sin(dir) * step; u.speed = step;
    } else {
      // 近い所へはそのまま横歩き・後ずさり(遅い)
      var st = Math.min(d, sp * 0.5); u.x += Math.cos(dir) * st; u.y += Math.sin(dir) * st; u.speed = st;
      if (wantFace != null) turnTo(u, wantFace, T.turn);
    }
    u.calm = 0;
    u.x = clamp(u.x, 5, W - 5); u.y = clamp(u.y, 5, H - 5);
  });
}
function turnTo(u, f, rate) { var d = angDiff(u.face, f); u.face += clamp(d, -rate, rate); }
function flee(b, u) {
  // 自分の陣の端へ逃げる。いちばん近い敵からは離れる
  var home = u.side === 'blue' ? H + 50 : -50, near = null, nd = 1e9;
  b.units.forEach(function (e) { if (e.side !== u.side && e.state === 'ok') { var d = dist(e.x, e.y, u.x, u.y); if (d < nd) { nd = d; near = e; } } });
  var vx = 0, vy = home > u.y ? 1 : -1;
  if (near && nd < 250) { vx += (u.x - near.x) / nd * 0.8; vy += (u.y - near.y) / nd * 0.4; }
  var l = Math.sqrt(vx * vx + vy * vy) || 1, sp = TYPES[u.type].run * 0.85 * (1 - 0.3 * u.fat);
  if (u.eng > 0) sp *= 0.5;
  u.face = Math.atan2(vy, vx);
  u.x = clamp(u.x + vx / l * sp, 5, W - 5); u.y += vy / l * sp; u.speed = sp;
  if (u.y > H + 20 || u.y < -20 || u.y >= H - 6 || u.y <= 6) {
    u.state = 'gone'; u.fled += u.men;
    log(b, u.side, u.name + 'は戦場から逃げ散った(' + Math.round(u.men) + '人)', 'lost');
  }
}
function separate(b) {
  // 味方どうしは重ならないように少し押し合う
  for (var i = 0; i < b.units.length; i++) {
    var a = b.units[i]; if (a.state !== 'ok') continue;
    for (var j = i + 1; j < b.units.length; j++) {
      var c = b.units[j]; if (c.state !== 'ok' || c.side !== a.side) continue;
      var A = geom(a), C = geom(c);
      if (!overlap(A, C, 1)) continue;
      var dx = c.x - a.x, dy = c.y - a.y, l = Math.sqrt(dx * dx + dy * dy) || 1, push = 0.8;
      if (a.eng === 0) { a.x -= dx / l * push; a.y -= dy / l * push; }
      if (c.eng === 0) { c.x += dx / l * push; c.y += dy / l * push; }
    }
  }
}

/* --- 戦う --- */
var SIDE_MULT = { front: 1, flank: 1.7, rear: 2.4 };
function contactLen(G, s) { return s === 'flank' ? G.d : G.w; }
function engagements(b) {
  var out = [], live = b.units.filter(function (u) { return u.state === 'ok' || u.state === 'rout'; }), G = {};
  live.forEach(function (u) { G[u.id] = geom(u); u.eng = 0; u.engSide = null; });
  for (var i = 0; i < live.length; i++) for (var j = i + 1; j < live.length; j++) {
    var a = live[i], c = live[j];
    if (a.side === c.side || (a.state === 'rout' && c.state === 'rout')) continue;
    if (!overlap(G[a.id], G[c.id], 2)) continue;
    var sa = sideHit(G[a.id], c.x, c.y, G[c.id]), sc = sideHit(G[c.id], a.x, a.y, G[a.id]);
    out.push({ a: a, c: c, sa: sa, sc: sc, GA: G[a.id], GC: G[c.id] });
    a.eng++; c.eng++;
    if (!a.engSide || SIDE_MULT[sa] > SIDE_MULT[a.engSide]) a.engSide = sa;
    if (!c.engSide || SIDE_MULT[sc] > SIDE_MULT[c.engSide]) c.engSide = sc;
  }
  return out;
}
function power(b, u, foe, mySide, foeSide, L) {
  // u が foe に与える1秒の損害
  if (u.state !== 'ok') return 0;
  var T = TYPES[u.type], fighters = L / T.sp * (mySide === 'front' ? Math.min(T.fight, u.ranks) : 1);
  fighters = Math.min(fighters, u.men);
  var p = fighters * BASE * T.melee * (1 - 0.5 * u.fat) * (0.5 + 0.5 * u.coh);
  if (foe.type === 'cav' || foe.type === 'gen') { if (mySide === 'front') p *= T.vsCav; }
  if ((u.type === 'cav' || u.type === 'gen') && (foe.type === 'spear') && foeSide === 'front') p *= 0.45; // 槍ぶすまの正面には騎兵は弱い
  var dh = hAt(b.map, u.x, u.y) - hAt(b.map, foe.x, foe.y);
  p *= clamp(1 + dh * 0.025, 0.75, 1.25); // 高い方が有利
  if (forestAt(b.map, u.x, u.y) && (u.type === 'cav' || u.type === 'gen')) p *= 0.6;
  var FT = TYPES[foe.type], def = FT.def * (foe.state === 'rout' ? 0.35 : 1);
  return p * SIDE_MULT[foeSide] / def;
}
function combat(b) {
  var engs = engagements(b), loss = {};
  engs.forEach(function (e) {
    var a = e.a, c = e.c;
    var L = Math.min(contactLen(e.GA, e.sa), contactLen(e.GC, e.sc));
    var key = a.id < c.id ? a.id + '|' + c.id : c.id + '|' + a.id;
    if (!b.contact) b.contact = {};
    if (!b.contact[key]) { charge(b, a, c, e.sc); charge(b, c, a, e.sa); }
    b.contact[key] = b.t;
    var da = power(b, a, c, e.sa, e.sc, L), dc = power(b, c, a, e.sc, e.sa, L);
    loss[c.id] = (loss[c.id] || 0) + da; loss[a.id] = (loss[a.id] || 0) + dc;
    a.killed += da; c.killed += dc;
    if (Math.random() < 0.5) b.fx.push({ k: 'clash', x: (a.x + c.x) / 2 + (Math.random() - 0.5) * L * 0.8, y: (a.y + c.y) / 2 + (Math.random() - 0.5) * 6, t: b.t });
  });
  if (b.contact) Object.keys(b.contact).forEach(function (k) { if (b.t - b.contact[k] > 3) delete b.contact[k]; });
  Object.keys(loss).forEach(function (id) { hurt(b, getUnit(b, id), loss[id], 1); });
  b.units.forEach(function (u) {
    if (u.state !== 'ok') return;
    if (u.eng > 0) { u.fat = Math.min(1, u.fat + 0.0016); u.coh = Math.max(0.15, u.coh - 0.0015); }
    else if (u.speed > 0) { u.fat = Math.min(1, u.fat + (u.run ? 0.0022 : 0.00015)); if (forestAt(b.map, u.x, u.y)) u.coh = Math.max(0.15, u.coh - (u.type === 'cav' ? 0.012 : 0.007)); else if (u.run) u.coh = Math.max(0.3, u.coh - 0.002); }
    else { u.fat = Math.max(0, u.fat - 0.0009); u.coh = Math.min(1, u.coh + 0.008); }
  });
}
function charge(b, a, c, cSide) {
  // ぶつかった瞬間の衝撃(走ってきた騎兵は大きい)
  var T = TYPES[a.type];
  if (a.state !== 'ok' || a.speed < T.run * 0.6) return;
  var m = SIDE_MULT[cSide], imp = a.men * 0.035 * T.charge / 3 * m * (0.6 + 0.4 * a.coh);
  if ((a.type === 'cav' || a.type === 'gen') && c.type === 'spear' && cSide === 'front' && c.state === 'ok') {
    hurt(b, a, a.men * 0.07, 2); a.morale -= 8; imp *= 0.15;
    log(b, a.side, a.name + 'の突撃は槍ぶすまに阻まれた', 'fight');
  } else if (T.charge >= 1) log(b, a.side, a.name + 'が' + (cSide === 'rear' ? '背後' : cSide === 'flank' ? '側面' : '正面') + 'から突撃した', 'fight');
  hurt(b, c, imp, 2.2);
  c.morale -= 6 * T.charge / 3 * m; c.coh = Math.max(0.15, c.coh - 0.15 * m);
  a.coh = Math.max(0.2, a.coh - 0.1);
  a.killed += imp;
}
function hurt(b, u, n, shock) {
  if (!u || n <= 0 || u.state === 'gone') return;
  n = Math.min(u.men, n);
  var before = u.men;
  u.men -= n; u.dead += n; u.lastHit = b.t;
  if (u.state === 'ok') {
    var T = TYPES[u.type], k = (n / Math.max(1, before)) * 100 * 2.7 * (shock || 1);
    var g = genAlive(b, u.side);
    if (g && g !== u && dist(g.x, g.y, u.x, u.y) < 260) k *= 0.7; else if (!g) k *= 1.2;
    if (u.ranks >= 12) k *= 0.8; else if (u.ranks <= 4 && u.type !== 'archer' && u.type !== 'cav') k *= 1.15;
    k *= 1.5 - 0.5 * u.coh;
    u.morale -= k;
  }
  if (u.men < 15) { u.dead += u.men; u.men = 0; u.state = 'gone'; log(b, u.side, u.name + 'は全滅した', 'lost'); }
}
function missiles(b) {
  b.units.forEach(function (u) {
    var T = TYPES[u.type];
    if (!T.range || u.state !== 'ok' || u.eng > 0 || u.ammo <= 0) return;
    if (u.reload > 0) { u.reload--; return; }
    var best = null, bd = 1e9, ot = u.order && u.order.k === 'attack' ? getUnit(b, u.order.target) : null;
    var cand = ot && ot.state !== 'gone' ? [ot] : b.units;
    cand.forEach(function (e) {
      if (e.side === u.side || e.state === 'gone' || !b.vis[u.side][e.id]) return;
      var d = dist(u.x, u.y, e.x, e.y); if (d > T.range) return;
      var a = Math.abs(angDiff(u.face, Math.atan2(e.y - u.y, e.x - u.x))); if (a > 1.25) return;
      if (e.eng > 0 && e.state === 'ok') return; // 味方と組み合っている敵は撃たない
      if (d < bd) { bd = d; best = e; }
    });
    if (!best) return;
    var Gt = geom(best), from = sideHit(Gt, u.x, u.y);
    var hits = u.men * 0.03 * clamp(best.ranks / 8, 0.5, 1.4) * (1 - 0.5 * bd / T.range) * (from === 'front' ? 0.7 : 1.3) / TYPES[best.type].def;
    if (forestAt(b.map, best.x, best.y)) hits *= 0.4;
    hits *= (0.6 + 0.4 * u.coh);
    hurt(b, best, hits, 0.6); u.killed += hits;
    u.ammo--; u.reload = T.reload; u.firedAt = b.t;
    b.fx.push({ k: 'volley', x: u.x, y: u.y, x2: best.x, y2: best.y, t: b.t, side: u.side });
    if (u.ammo === 0) log(b, u.side, u.name + 'の矢が尽きた', 'warn');
  });
}

/* --- 士気:崩れる・立て直す --- */
function morale(b) {
  b.units.forEach(function (u) {
    var T = TYPES[u.type];
    if (u.state === 'ok') {
      var top = T.mor * (1 - 0.25 * (u.rallied || 0)); // 一度崩れた隊は、もう元の士気には戻らない
      if (u.eng > 0) { u.morale -= 0.008 + 0.04 * u.fat; if (u.engSide === 'flank') u.morale -= 0.12; else if (u.engSide === 'rear') u.morale -= 0.3; }
      else if (b.t - u.lastHit > 15) { var g = genAlive(b, u.side); u.morale = Math.min(top, u.morale + (g && dist(g.x, g.y, u.x, u.y) < 260 ? 0.1 : 0.04)); }
      if (u.morale <= 0) rout(b, u);
    } else if (u.state === 'rout') {
      var near = b.units.some(function (e) { return e.side !== u.side && e.state === 'ok' && dist(e.x, e.y, u.x, u.y) < 320; });
      if (!near && (u.rallied || 0) < 2 && u.type !== 'gen') {
        var g2 = genAlive(b, u.side);
        u.morale += g2 && dist(g2.x, g2.y, u.x, u.y) < 300 ? 0.2 : 0.05;
        if (u.morale >= 30 && u.men > 80 && b.t - u.routAt > 60) { u.state = 'ok'; u.rallied = (u.rallied || 0) + 1; u.order = null; u.run = false; u.coh = 0.3; u.face = u.side === 'blue' ? -Math.PI / 2 : Math.PI / 2; log(b, u.side, u.name + 'が踏みとどまった', 'rally'); }
      } else u.morale = Math.min(u.morale, 0);
    }
  });
}
function rout(b, u) {
  u.state = 'rout'; u.morale = 0; u.order = null; u.pending = null; u.run = true; u.routAt = b.t;
  log(b, u.side, u.name + 'が崩れて逃げ出した', 'rout');
  if (b.vis[other(u.side)][u.id]) log(b, other(u.side), '敵の' + TYPES[u.type].name + 'が崩れた', 'win');
  var shock = u.type === 'gen' ? 22 : 6;
  if (u.type === 'gen') { log(b, u.side, '本陣が崩れた!全軍が動揺している', 'rout'); log(b, other(u.side), '敵の本陣が崩れた', 'win'); }
  b.units.forEach(function (o) {
    if (o === u || o.side !== u.side || o.state !== 'ok') return;
    if (u.type === 'gen' || dist(o.x, o.y, u.x, u.y) < 200) o.morale -= shock;
  });
}

/* --- CPUの考え --- */
function aiThink(b, side) {
  var my = b.units.filter(function (u) { return u.side === side && u.state === 'ok'; });
  var en = b.units.filter(function (u) { return u.side !== side && u.state !== 'gone' && b.vis[side][u.id]; });
  var enOk = en.filter(function (u) { return u.state === 'ok'; });
  if (!my.length) return;
  var fwd = side === 'blue' ? -1 : 1, faceF = side === 'blue' ? -Math.PI / 2 : Math.PI / 2;
  var w = function (u) { return u.men * (u.type === 'cav' ? 1.4 : u.type === 'archer' ? 0.6 : u.type === 'gen' ? 1 : 1) * (0.4 + u.morale / 120); };
  var mine = my.reduce(function (s, u) { return s + w(u); }, 0), theirs = enOk.reduce(function (s, u) { return s + w(u); }, 0);
  var inf = my.filter(function (u) { return u.type === 'spear' || u.type === 'sword'; });
  var infX = inf.length ? inf.reduce(function (s, u) { return s + u.x; }, 0) / inf.length : W / 2;
  var infY = inf.length ? inf.reduce(function (s, u) { return s + u.y; }, 0) / inf.length : (side === 'blue' ? H - 230 : 230);
  var attack = theirs === 0 || mine >= theirs * 0.95 || b.t > 1800;
  var enInf = enOk.filter(function (u) { return u.type !== 'cav' && u.type !== 'gen'; });
  function nearest(u, list) { var best = null, bd = 1e9; list.forEach(function (e) { var d = dist(u.x, u.y, e.x, e.y); if (d < bd) { bd = d; best = e; } }); return best; }
  inf.forEach(function (u) {
    if (u.eng > 0) return;
    if (attack && enInf.length) {
      // 自分の正面にいる敵の歩兵へ(横へずれすぎない)
      var t = nearest({ x: u.x, y: u.y + fwd * 200 }, enInf);
      var d = dist(u.x, u.y, t.x, t.y);
      giveOrder(b, side, u.id, { k: 'attack', target: t.id, run: d < 70 });
    } else if (!u.order) {
      var c = enOk.length ? nearest(u, enOk) : null;
      if (c && dist(c.x, c.y, u.x, u.y) < 400) { var f = Math.atan2(c.y - u.y, c.x - u.x); if (Math.abs(angDiff(u.face, f)) > 0.6) giveOrder(b, side, u.id, { k: 'move', x: u.x, y: u.y, face: f }); }
    }
  });
  my.filter(function (u) { return u.type === 'archer'; }).forEach(function (u) {
    if (u.eng > 0) return;
    var t = nearest(u, enOk); if (!t) return;
    var d = dist(u.x, u.y, t.x, t.y);
    if (d < 75 && t.type !== 'archer') { giveOrder(b, side, u.id, { k: 'move', x: u.x, y: u.y - fwd * 150, face: faceF, run: true }); return; }
    if (u.ammo > 0 && d > TYPES.archer.range * 0.9) {
      var tx = u.x + (t.x - u.x) / d * (d - TYPES.archer.range * 0.75), ty = u.y + (t.y - u.y) / d * (d - TYPES.archer.range * 0.75);
      giveOrder(b, side, u.id, { k: 'move', x: tx, y: ty, face: Math.atan2(t.y - ty, t.x - tx) });
    } else if (u.ammo === 0 && !u.order) giveOrder(b, side, u.id, { k: 'move', x: infX, y: infY - fwd * 60, face: faceF });
  });
  var enCav = enOk.filter(function (u) { return u.type === 'cav'; });
  my.filter(function (u) { return u.type === 'cav'; }).forEach(function (u, i) {
    if (u.eng > 0) return;
    // 1) 味方と組み合っている敵の脇腹・背中を突く 2) 敵の騎兵を叩く 3) 翼で待つ
    var busy = enOk.filter(function (e) { return e.eng > 0 && e.type !== 'spear'; }).concat(en.filter(function (e) { return e.state === 'rout'; }));
    var t = busy.length ? nearest(u, busy) : null;
    if (t && dist(t.x, t.y, u.x, u.y) < 700) {
      var G = geom(t), bx = t.x - G.fx * (G.hd + 40), by = t.y - G.fy * (G.hd + 40);
      if (t.state === 'rout' || dist(u.x, u.y, bx, by) < 60) giveOrder(b, side, u.id, { k: 'attack', target: t.id, run: true });
      else giveOrder(b, side, u.id, { k: 'move', x: bx + (u.x < t.x ? -30 : 30), y: by, run: true });
      return;
    }
    var c = enCav.length ? nearest(u, enCav) : null;
    if (c && dist(c.x, c.y, u.x, u.y) < 600 && w(u) > w(c) * 0.8) { giveOrder(b, side, u.id, { k: 'attack', target: c.id, run: dist(c.x, c.y, u.x, u.y) < 200 }); return; }
    if (!u.order && attack && b.t > 300) {
      var wing = i % 2 === 0 ? -1 : 1, ex = enInf.length ? enInf.reduce(function (s, e) { return wing < 0 ? Math.min(s, e.x) : Math.max(s, e.x); }, wing < 0 ? 1e9 : -1e9) : W / 2;
      giveOrder(b, side, u.id, { k: 'move', x: clamp(ex + wing * 140, 40, W - 40), y: infY + fwd * 250, face: faceF });
    }
  });
  var g = my.filter(function (u) { return u.type === 'gen'; })[0];
  if (g && g.eng === 0) {
    var gy = infY - fwd * 160, threat = enOk.some(function (e) { return dist(e.x, e.y, g.x, g.y) < 180; });
    if (threat) giveOrder(b, side, g.id, { k: 'move', x: g.x, y: g.y - fwd * 200, face: faceF, run: true });
    else if (dist(g.x, g.y, infX, gy) > 120) giveOrder(b, side, g.id, { k: 'move', x: infX, y: gy, face: faceF });
  }
}

/* --- 決着 --- */
function strength(b, side) { return b.units.reduce(function (s, u) { return s + (u.side === side && u.state === 'ok' ? u.men : 0); }, 0); }
function checkEnd(b) {
  ['blue', 'red'].forEach(function (side) {
    if (b.result) return;
    var s = strength(b, side), g = genAlive(b, side);
    if (s < b.start[side] * 0.3 || (!g && s < b.start[side] * 0.45)) finish(b, other(side), 'rout');
  });
  if (!b.result && b.t >= END_TIME) finish(b, null, 'night');
}
function finish(b, winner, how) {
  b.phase = 'end';
  var res = { winner: winner, how: how, t: b.t, sides: {} };
  // 負けた側の逃げる兵は、勝った側の騎兵に追い討ちされる
  var freshCav = winner ? b.units.filter(function (u) { return u.side === winner && u.type === 'cav' && u.state === 'ok'; }).reduce(function (s, u) { return s + u.men * (1 - u.fat); }, 0) : 0;
  ['blue', 'red'].forEach(function (side) {
    var dead = 0, fled = 0, left = 0, routing = 0;
    b.units.forEach(function (u) {
      if (u.side !== side) return;
      dead += u.dead; fled += u.fled;
      if (u.state === 'rout') routing += u.men; else if (u.state === 'ok') left += u.men;
    });
    var chase = 0;
    if (winner && side !== winner) {
      chase = Math.round((routing + left * 0.3) * Math.min(0.45, 0.08 + freshCav / 2500));
      dead += chase; fled += routing - Math.min(routing, chase) + Math.round(left * 0.3 - Math.max(0, chase - routing));
      left = Math.round(left * 0.7);
    } else fled += routing;
    res.sides[side] = { start: b.start[side], dead: Math.round(dead), fled: Math.max(0, Math.round(fled)), left: Math.max(0, Math.round(left)), chase: chase };
  });
  b.result = res;
  var txt = how === 'night' ? '日が暮れた。決着はつかなかった' : (winner === 'blue' ? '青' : '赤') + 'の勝ち。敵の軍は崩れ去った';
  log(b, 'blue', txt, 'end'); log(b, 'red', txt, 'end');
}

/* --- 1秒進める --- */
function step(b) {
  if (b.phase !== 'battle') return;
  b.t += 1;
  if (b.fx.length) b.fx = b.fx.filter(function (f) { return b.t - f.t <= 2; });
  ['blue', 'red'].forEach(function (side) { if (b.ai[side] && b.t >= b.aiNext[side]) { b.aiNext[side] = b.t + 12; aiThink(b, side); } });
  moveMsgs(b);
  moveUnits(b);
  separate(b);
  combat(b);
  missiles(b);
  morale(b);
  if (b.t % 2 === 0) computeVision(b);
  checkEnd(b);
}
function run(b, seconds) { for (var i = 0; i < seconds && b.phase === 'battle'; i++) step(b); }

/* --- 時計(時刻で計る) --- */
function Clock(b) { this.b = b; this.speed = 0; this.acc = 0; this.last = null; this.onStep = null; }
Clock.prototype.advance = function (nowMs) {
  if (this.last == null) { this.last = nowMs; return 0; }
  var dt = Math.min(250, Math.max(0, nowMs - this.last)); this.last = nowMs;
  if (!this.speed || this.b.phase !== 'battle') return 0;
  this.acc += dt / 1000 * this.speed;
  var n = 0;
  while (this.acc >= 1 && n < 200) { step(this.b); this.acc -= 1; n++; if (this.onStep) this.onStep(); if (this.b.phase !== 'battle') { this.acc = 0; break; } }
  if (n >= 200) this.acc = 0;
  return n;
};
Clock.prototype.frac = function () { return this.acc; };

root.__kaisen = {
  VERSION: VERSION, W: W, H: H, CELL: CELL, GW: GW, GH: GH, DEPLOY: DEPLOY, TYPES: TYPES, ARMY: ARMY, END_TIME: END_TIME,
  createBattle: createBattle, step: step, run: run, Clock: Clock, giveOrder: giveOrder, deployUnit: deployUnit, setReady: setReady,
  getUnit: getUnit, general: general, geom: geom, contains: contains, hAt: hAt, forestAt: forestAt, genMap: genMap, files: files,
  clockText: clockText, inZone: inZone, strength: strength, computeVision: computeVision, other: other, aiThink: aiThink, rng: rng
};
})(typeof window !== 'undefined' ? window : globalThis);
