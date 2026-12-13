/* ===== 友達と対戦(ブラウザどうしを直接つなぐ) =====
   部屋を作った人(親・青)の画面が会戦をまるごと計算し、入った人(子・赤)には、赤から見えているものだけを送る。
   子は命令を親へ送るだけ。だから森に隠れた部隊のデータは子の画面に届かず、端末ごとに戦況がずれることもない。
   GitHub Pages に置いたままで動く(サーバーもアカウントも鍵も要らない)。?net=local を付けると、同じブラウザのタブどうしでつなぐ(試し用)。 */
var NET_APP = 'nisenonamae-kaisen';
var NET_LIB = 'https://cdn.jsdelivr.net/npm/trystero@0.27.0/+esm';
var SNAP_MS = 200;
var CODE_CHARS = 'ACDEFHJKLMNPRTUVWXY3479';
var BUILD = (function () {
  var t = ''; Array.prototype.forEach.call(document.scripts, function (el) { t += el.textContent; });
  var h = 2166136261; for (var i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
})();
var Net = { mode: 'off', code: null, tx: null, guests: {}, hostId: null, force: false, lastSnap: 0, snapAt: 0, pending: false, state: 'wait', world: false, firstView: false };

function makeCode() {
  var a = new Uint8Array(4), s = '';
  if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(a); else for (var i = 0; i < 4; i++) a[i] = Math.floor(Math.random() * 256);
  for (var j = 0; j < 4; j++) s += CODE_CHARS[a[j] % CODE_CHARS.length];
  return s;
}
function useLocal() { return /[?&]net=local\b/.test(location.search); }
function localTransport(code) {
  var me = 'L' + Math.random().toString(36).slice(2, 9), bc = new BroadcastChannel('ks-room-' + code), known = {};
  var o = { onMsg: null, onJoin: null, onLeave: null };
  o.send = function (d, to) { bc.postMessage({ k: 'd', from: me, to: to || null, d: d }); };
  o.leave = function () { try { bc.postMessage({ k: 'bye', from: me }); bc.close(); } catch (e) {} };
  bc.onmessage = function (e) {
    var m = e.data; if (!m || m.from === me || (m.to && m.to !== me)) return;
    if (m.k === 'hi') { if (!known[m.from]) { known[m.from] = 1; bc.postMessage({ k: 'hi', from: me }); if (o.onJoin) o.onJoin(m.from); } return; }
    if (m.k === 'bye') { if (known[m.from]) { delete known[m.from]; if (o.onLeave) o.onLeave(m.from); } return; }
    if (m.k === 'd' && o.onMsg) o.onMsg(m.d, m.from);
  };
  window.addEventListener('pagehide', function () { o.leave(); });
  setTimeout(function () { bc.postMessage({ k: 'hi', from: me }); }, 50);
  return Promise.resolve(o);
}
function p2pTransport(code) {
  return import(NET_LIB).then(function (T) {
    var room = T.joinRoom({ appId: NET_APP, password: 'ks-' + code, identity: 'none' }, code);
    var act = room.makeAction('ks');
    var o = { onMsg: null, onJoin: null, onLeave: null };
    o.send = function (d, to) { try { var pr = act.send(d, to ? { target: to } : undefined); if (pr && pr.catch) pr.catch(function () {}); } catch (e) {} };
    o.leave = function () { try { room.leave(); } catch (e) {} };
    act.onMessage(function (d, ctx) { if (o.onMsg) o.onMsg(d, ctx.peerId); });
    room.onPeerJoin(function (ctx) { if (o.onJoin) o.onJoin(ctx.peerId); });
    room.onPeerLeave(function (ctx) { if (o.onLeave) o.onLeave(ctx.peerId); });
    if (room.onError) room.onError(function (err) { if (err && err.code === 'connection-failed') netStatus('ng', 'この回線では直接つながりませんでした'); });
    window.addEventListener('pagehide', function () { o.leave(); });
    return o;
  });
}
function openTransport(code) { return useLocal() ? localTransport(code) : p2pTransport(code); }
function netSend(d, to) { if (Net.tx) Net.tx.send(d, to || (Net.mode === 'guest' ? Net.hostId : null)); }
function netForce() {
  if (Net.mode !== 'host') return;
  Net.force = true;
  if (!Net.flushT) Net.flushT = setTimeout(function () { Net.flushT = null; netPump(nowMs()); }, 0);
}
function netStatus(kind, text) {
  Net.state = kind;
  ['hostDot', 'joinDot'].forEach(function (id) { $(id).className = 'dot ' + kind; });
  ['hostState', 'joinState'].forEach(function (id) { $(id).textContent = text; });
  renderNetBadge();
}
function renderNetBadge() {
  var x = $('netBadge'); if (!x) return;
  if (Net.mode === 'off') { x.hidden = true; return; }
  x.hidden = false;
  var n = Object.keys(Net.guests).length;
  $('netDot').className = 'dot ' + (Net.mode === 'host' ? (n ? 'ok' : 'wait') : Net.state);
  $('netText').textContent = Net.code + (Net.mode === 'host' ? (n ? '・対戦中' : '・待機') : Net.state === 'ok' ? '・対戦中' : '・待機');
}
function showMismatch() { $('lostDlg').classList.add('open'); }

/* --- 親 --- */
function netHost(code) {
  code = code || makeCode();
  Net.mode = 'host'; Net.code = code; S.mode = 'net'; S.side = 'blue'; S.flip = false;
  try { history.replaceState(null, '', location.pathname + location.search + '#host=' + code); } catch (e) {}
  $('roomCode').textContent = code;
  newBattle(Math.floor(Math.random() * 1e6) + 1);
  netStatus('wait', 'つなぐ準備をしています…');
  openTransport(code).then(function (tx) {
    Net.tx = tx;
    tx.onJoin = function (id) { tx.send({ t: 'ping' }, id); };
    tx.onMsg = function (d, from) { hostOnMsg(d, from); };
    tx.onLeave = function (id) { hostDrop(id); };
    netStatus('wait', '友達を待っています');
  }, function () { netStatus('ng', 'つなぐ部品を読み込めませんでした(ネットにつながっていますか)'); });
}
function hostOnMsg(d, from) {
  if (!d || !d.t) return;
  if (d.t === 'hello') {
    if (d.build !== BUILD) { Net.tx.send({ t: 'mismatch' }, from); showMismatch(); return; }
    var others = Object.keys(Net.guests).filter(function (k) { return k !== from; });
    if (others.length) { Net.tx.send({ t: 'say', text: 'この部屋はもう満員です' }, from); return; }
    var fresh = !Net.guests[from];
    if (fresh) Net.guests[from] = { id: from, lastSeq: 0, lastT: -1 };
    S.b.ai.red = false;
    Net.tx.send({ t: 'welcome' }, from);
    if (fresh) toast('友達がつながりました(赤軍)', 'good');
    netStatus('ok', '友達とつながっています');
    netForce(); renderBar();
    return;
  }
  var g2 = Net.guests[from]; if (!g2) return;
  if (d.t === 'act') hostAct(d);
}
function hostDrop(id) {
  if (!Net.guests[id]) return;
  delete Net.guests[id];
  if (S.b) S.b.ai.red = true;
  toast('友達が抜けました。赤軍はAIが引き継ぎます', 'bad');
  netStatus('wait', '友達を待っています'); renderBar();
}
function hostAct(d) {
  var b = S.b;
  if (d.a === 'order' && d.o) K.giveOrder(b, 'red', d.id, d.o);
  else if (d.a === 'ready') { K.setReady(b, 'red', !!d.v); afterReady(); }
  else if (d.a === 'run') { if (!!d.v !== S.running) { setRunning(!!d.v); toast(d.v ? '友達が時間を進めました' : '友達が止めました'); } }
  else if (d.a === 'speed') { if ([2, 5, 10, 25].indexOf(+d.v) >= 0) setSpeed(+d.v); }
  netForce(); S.dirty = true; renderBar();
}
function viewFor(gst) {
  // 赤から見えるものだけ。敵(青)は今見えている部隊だけ、兵の数は大まかに
  var b = S.b, side = 'red', vis = b.vis[side] || {}, units = [];
  b.units.forEach(function (u) {
    if (u.side === side) { units.push(u); return; }
    if (u.state === 'gone' || !vis[u.id]) return;
    units.push({ id: u.id, side: u.side, type: u.type, name: u.name, men: Math.max(50, Math.round(u.men / 50) * 50), max: u.max, ranks: u.ranks, x: u.x, y: u.y, face: u.face, px: u.px, py: u.py, pface: u.pface, state: u.state, eng: u.eng, engSide: u.engSide, morale: 50 });
  });
  var logs = b.log.filter(function (e) { return e.seq > gst.lastSeq && e.side === side; });
  gst.lastSeq = b.logSeq;
  return { t: 'view', seed: S.seed, couriers: b.couriers, phase: b.phase, time: b.t, units: units, msgs: b.msgs.filter(function (m) { return m.side === side; }), fx: b.fx, log: logs, ready: b.ready, ai: b.ai, result: b.result, running: S.running, speed: S.speed };
}
function netPump(now) {
  if (Net.mode !== 'host' || !Net.tx) return;
  var ids = Object.keys(Net.guests); if (!ids.length) { Net.force = false; return; }
  if (!Net.force && !(S.running && now - Net.lastSnap >= SNAP_MS)) return;
  var forced = Net.force; Net.force = false; Net.lastSnap = now;
  ids.forEach(function (id) {
    var gst = Net.guests[id];
    if (!forced && gst.lastT === S.b.t) return;
    if (gst.seed !== S.seed) { gst.seed = S.seed; gst.lastSeq = 0; }
    gst.lastT = S.b.t;
    Net.tx.send(viewFor(gst), id);
  });
}

/* --- 子 --- */
function GuestClock() { this.speed = 0; this.last = null; }
GuestClock.prototype.advance = function () { if (Net.pending) { Net.pending = false; return 1; } return 0; };
GuestClock.prototype.frac = function () { var dur = Math.max(SNAP_MS, 1000 / Math.max(1, S.speed || 5)); return Math.min(1, (nowMs() - Net.snapAt) / dur); };
function netJoin(code) {
  code = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length !== 4) { netStatus('ng', 'コードは4文字です'); return; }
  if (Net.tx) return;
  Net.mode = 'guest'; Net.code = code; S.mode = 'net'; S.side = 'red'; S.flip = true;
  try { history.replaceState(null, '', location.pathname + location.search + '#room=' + code); } catch (e) {}
  netStatus('wait', '部屋を探しています…');
  openTransport(code).then(function (tx) {
    Net.tx = tx;
    var hello = function (to) { tx.send({ t: 'hello', build: BUILD }, to); };
    tx.onJoin = function (id) { hello(id); };
    tx.onMsg = function (d, from) {
      if (!d || !d.t) return;
      if (d.t === 'ping') { hello(from); return; }
      if (d.t === 'mismatch') { showMismatch(); return; }
      if (d.t === 'welcome') { Net.hostId = from; netStatus('ok', 'つながりました'); return; }
      if (d.t === 'say') { toast(d.text, 'bad'); return; }
      if (from !== Net.hostId) return;
      if (d.t === 'view') applyView(d);
    };
    tx.onLeave = function (id) {
      if (id !== Net.hostId) return;
      Net.hostId = null; S.running = false;
      netStatus('wait', '親との接続が切れました。親が開き直すと自動でつながります');
      toast('親との接続が切れました', 'bad'); renderBar();
    };
  }, function () { netStatus('ng', 'つなぐ部品を読み込めませんでした(ネットにつながっていますか)'); });
}
function applyView(v) {
  if (!Net.world || S.seed !== v.seed) { // 地形は種から手元で作る(送らない)
    S.seed = v.seed; S.b = K.createBattle({ seed: v.seed, aiRed: false });
    S.clock = new GuestClock(); S.terrain = null; S.sel = null; S.logSeq = 0; S.resultShown = false;
    $('resultDlg').classList.remove('open');
    Net.world = true; fit();
  }
  var b = S.b, prev = {};
  b.units.forEach(function (u) { prev[u.id] = u; });
  v.units.forEach(function (u) {
    var p = prev[u.id];
    if (p && v.phase === 'battle') { var dp = dispPos(p); u.px = dp.x; u.py = dp.y; u.pface = dispFace(p); }
    else { u.px = u.x; u.py = u.y; u.pface = u.face; }
  });
  if (v.log.length && v.log[0].seq <= (b.log.length ? b.log[b.log.length - 1].seq : 0) && b.t > v.time) b.log = [];
  b.units = v.units; b.msgs = v.msgs; b.t = v.time; b.phase = v.phase; b.ready = v.ready; b.ai = v.ai; b.fx = v.fx; b.couriers = v.couriers; b.result = v.result;
  b.vis.red = {}; v.units.forEach(function (u) { if (u.side !== 'red') b.vis.red[u.id] = true; });
  v.log.forEach(function (e) { b.log.push(e); }); if (b.log.length > 400) b.log.splice(0, b.log.length - 400);
  S.running = !!v.running; S.speed = v.speed || S.speed;
  if (!Net.firstView) { Net.firstView = true; $('modeDlg').classList.remove('open'); toast('部屋に入りました。あなたは赤軍です', 'good'); }
  if (!b.result && S.resultShown) { S.resultShown = false; $('resultDlg').classList.remove('open'); }
  Net.snapAt = nowMs(); Net.pending = true; S.dirty = true;
  renderBar();
}

/* --- 遊び方を選ぶ --- */
function showPane(id) { ['paneMode', 'paneRoom', 'paneHost', 'paneJoin'].forEach(function (p) { $(p).hidden = p !== id; }); }
function pickMode(m) {
  if (m === 'cpu') { S.mode = 'cpu'; S.god = false; S.side = 'blue'; newBattle(Math.floor(Math.random() * 1e6) + 1); $('modeDlg').classList.remove('open'); toast('布陣して「開戦」を押してください'); return; }
  if (m === 'lab') { S.mode = 'lab'; S.god = true; S.side = 'blue'; newBattle(Math.floor(Math.random() * 1e6) + 1); $('modeDlg').classList.remove('open'); toast('実験室:両軍が全部見えます。▶で始まります'); return; }
  showPane('paneRoom');
}
function inviteUrl() { return location.origin + location.pathname + location.search + '#room=' + Net.code; }
function bindNet() {
  Array.prototype.forEach.call(document.querySelectorAll('[data-mode]'), function (x) { x.onclick = function () { pickMode(x.dataset.mode); }; });
  Array.prototype.forEach.call(document.querySelectorAll('[data-back]'), function (x) { x.onclick = function () { showPane(x.dataset.back); }; });
  $('mkRoom').onclick = function () { showPane('paneHost'); if (!Net.tx) netHost(); };
  $('goJoin').onclick = function () { showPane('paneJoin'); setTimeout(function () { $('codeIn').focus(); }, 30); };
  $('joinBtn').onclick = function () { netJoin($('codeIn').value); };
  $('codeIn').addEventListener('keydown', function (e) { if (e.key === 'Enter') netJoin($('codeIn').value); });
  $('shareBtn').onclick = function () {
    var url = inviteUrl();
    if (navigator.share) { navigator.share({ title: '会戦で対戦', text: '部屋のコード ' + Net.code, url: url }).catch(function () {}); return; }
    if (navigator.clipboard) navigator.clipboard.writeText(url).then(function () { toast('招待リンクをコピーしました'); }, function () { toast(url); });
    else toast(url);
  };
  $('hostGo').onclick = function () { $('modeDlg').classList.remove('open'); };
  $('netBadge').onclick = function () { if (Net.mode === 'host') { showPane('paneHost'); $('hostGo').textContent = '閉じる'; $('modeDlg').classList.add('open'); } else toast(Net.state === 'ok' ? '部屋 ' + Net.code + ' につながっています' : '部屋 ' + Net.code + ' の親を待っています'); };
  $('reloadBtn').onclick = function () { location.reload(); };
}
function boot() {
  var h = location.hash, m;
  S.b = K.createBattle({ seed: 1 }); S.clock = new K.Clock(S.b); fit();
  if ((m = /room=([A-Za-z0-9]{4})/.exec(h))) { showPane('paneJoin'); $('codeIn').value = m[1].toUpperCase(); netJoin(m[1]); }
  else if ((m = /host=([A-Za-z0-9]{4})/.exec(h))) { showPane('paneHost'); netHost(m[1].toUpperCase()); }
  else showPane('paneMode');
  renderAll();
}
