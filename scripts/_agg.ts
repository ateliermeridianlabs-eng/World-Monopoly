import { CROWN_MAP, mapIndex } from '../src/war/data';
import { createGame, resolveRound, submitOrders } from '../src/war/engine';
import { score } from '../src/war/engine/score';
import { planOrders } from '../src/war/bot';
const [n = 2, games = 40, realmsArg = ''] = process.argv.slice(2);
const N = Number(n), G = Number(games);
const realms = realmsArg ? realmsArg.split(',') : [];
const map = CROWN_MAP!; const idx = mapIndex(map.id); const total = idx.landIds.length;
const rows: any[] = [];
for (let g = 0; g < G; g++) {
  let s = createGame(Array.from({ length: N }, (_, i) => ({ name: 'B' + i, kind: 'bot' as const, difficulty: 'normal' as const, realm: realms[i] })), 7000 + g, { map, pace: 'standard' });
  let peakProv = s.players.map(() => 0), provAt = { 30: 0, 60: 0 } as any, wildAt: any = {};
  while (!s.winner && s.round <= s.roundLimit + 1) {
    for (const p of s.players) s = submitOrders(s, p.id, planOrders(s, p.id)).state;
    s = resolveRound(s);
    s.players.forEach((p, i) => { const o = Object.values(s.provinces).filter(v => v.owner === p.id).length; peakProv[i] = Math.max(peakProv[i], o); });
    if ([30, 60].includes(s.round)) wildAt[s.round] = Object.values(s.provinces).filter(v => v.owner === 'neutral').length;
  }
  const prov = s.players.map(p => Object.values(s.provinces).filter(v => v.owner === p.id).length);
  const sc = s.players.map(p => Math.round(score(s, p.id))).sort((a, b) => b - a);
  const rebel = s.players.filter(p => p.rebel).length;
  rows.push({ reason: s.winner?.reason, rounds: s.round, prov, peak: Math.max(...peakProv), margin: (sc[0] - sc[1]) / sc[0], topShare: Math.max(...prov) / total, wild: Object.values(s.provinces).filter(v => v.owner === 'neutral').length, rebel, pvp: s.stats.firstPvpBattle, caps: s.stats.captures, wildAt });
}
const med = (a: number[]) => { const b = [...a].sort((x, y) => x - y); return b[Math.floor(b.length / 2)]; };
console.log(`players ${N} realms ${realms.join(',') || 'default'} games ${G}`);
console.log('median final provinces per player', med(rows.flatMap(r => r.prov)), 'max', Math.max(...rows.flatMap(r => r.prov)));
console.log('median top-player land share', (med(rows.map(r => r.topShare * 100))).toFixed(1) + '%', 'max', (Math.max(...rows.map(r => r.topShare)) * 100).toFixed(1) + '%', '(Domination needs 30%)');
console.log('median wild provinces left at end', med(rows.map(r => r.wild)), 'of', total, '| at r30', med(rows.map(r => r.wildAt[30])), 'r60', med(rows.map(r => r.wildAt[60])));
console.log('median score margin winner vs 2nd', (med(rows.map(r => r.margin * 100))).toFixed(1) + '%', '| games decided by <5%:', rows.filter(r => r.margin < .05).length);
console.log('median captures per game', med(rows.map(r => r.caps)), '| first pvp', med(rows.map(r => r.pvp ?? 999)), '| rebel players', rows.reduce((a, r) => a + r.rebel, 0));
console.log('reasons', JSON.stringify(rows.reduce((m: any, r) => (m[r.reason] = (m[r.reason] ?? 0) + 1, m), {})));
