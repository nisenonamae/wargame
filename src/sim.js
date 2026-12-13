require('./engine.js'); const K = globalThis.__kaisen;
const N = +process.argv[2] || 20, verbose = process.argv[3] === 'v';
let rows = [], t0 = Date.now();
for (let s = 1; s <= N; s++) {
  const b = K.createBattle({ seed: s, aiBlue: true, aiRed: true });
  K.setReady(b, 'blue', true);
  let firstContact = null, kinds = {};
  while (b.phase === 'battle') { K.step(b); if (firstContact === null && b.units.some(u => u.eng > 0)) firstContact = b.t; }
  b.log.forEach(e => kinds[e.kind] = (kinds[e.kind] || 0) + 1);
  const r = b.result, B = r.sides.blue, R = r.sides.red;
  const routs = b.log.filter(e => e.kind === 'rout' && e.side === 'blue').length + b.log.filter(e => e.kind === 'rout' && e.side === 'red').length;
  const charges = b.log.filter(e => /突撃した/.test(e.text)).length / 1, stopped = b.log.filter(e => /阻まれた/.test(e.text)).length;
  const arrowsLeft = b.units.filter(u => u.type === 'archer').map(u => u.ammo).join('/');
  const msgsKilled = b.log.filter(e => /伝令が討たれた/.test(e.text)).length, rally = b.log.filter(e => e.kind === 'rally').length;
  rows.push({ s, win: r.winner || 'draw', min: Math.round(r.t / 60), contactMin: firstContact && Math.round(firstContact / 60), bDead: B.dead, bFled: B.fled, bLeft: B.left, rDead: R.dead, rFled: R.fled, rLeft: R.left, routs, rally, charges, stopped, arrowsLeft, msgsKilled });
  if (verbose && s === 1) b.log.slice(0, 80).forEach(e => console.log(K.clockText(e.t), e.side, e.text));
}
console.table(rows);
const avg = k => (rows.reduce((a, r) => a + (r[k] || 0), 0) / rows.length).toFixed(1);
console.log('avg min', avg('min'), 'contact', avg('contactMin'), 'loserDead%', (rows.reduce((a, r) => a + (r.win === 'blue' ? r.rDead / 5640 : r.win === 'red' ? r.bDead / 5640 : 0), 0) / rows.length * 100).toFixed(1), 'winnerDead%', (rows.reduce((a, r) => a + (r.win === 'blue' ? r.bDead / 5640 : r.win === 'red' ? r.rDead / 5640 : 0), 0) / rows.length * 100).toFixed(1), 'wins', rows.filter(r => r.win === 'blue').length, rows.filter(r => r.win === 'red').length, rows.filter(r => r.win === 'draw').length, 'ms', Date.now() - t0);
