import { CROWN_MAP, mapIndex } from '../src/war/data';
import { createGame, resolveRound, submitOrders } from '../src/war/engine';
import { score } from '../src/war/engine/score';
import { planOrders } from '../src/war/bot';
const [seed = 1, n = 2, verbose = 0] = process.argv.slice(2).map(Number);
const map = CROWN_MAP!;
const idx = mapIndex(map.id);
const NAMES = ['Ash','Bryn','Cael'];
let s = createGame(Array.from({ length: n }, (_, i) => ({ realm: process.env.REALMS?.split(',')[i], name: NAMES[i], kind: 'bot' as const, difficulty: 'normal' as const })), seed, { map, pace: 'standard' });
// distance between capitals
const bfs = (a: string, b: string) => { const d = new Map([[a,0]]); const q=[a]; while(q.length){const c=q.shift()!; if(c===b) return d.get(c)!; for(const l of idx.province.get(c)!.links){ if(!d.has(l)){d.set(l,d.get(c)!+1);q.push(l);} } } return -1; };
const caps = s.players.map(p => p.homeCapital);
console.log('realms', s.players.map(p=>p.id+':'+p.homeCapital).join(' '));
for (let i=0;i<caps.length;i++) for(let j=i+1;j<caps.length;j++) console.log(`dist ${caps[i]}-${caps[j]} = ${bfs(caps[i],caps[j])} provinces`);
const total = idx.landIds.length;
console.log('land provinces', total, 'dom30', Math.ceil(.3*total));
const summ = () => s.players.map(p => { const own = Object.values(s.provinces).filter(v=>v.owner===p.id).length; const army = s.units.filter(u=>u.owner===p.id&&u.type!=='chief'&&u.type!=='scout').length; return `${p.id} a${p.age} pop${p.population} prov${own} army${army} sc${Math.round(score(s,p.id))}`; }).join(' | ');
while (!s.winner && s.round <= s.roundLimit + 1) {
  for (const p of s.players) s = submitOrders(s, p.id, planOrders(s, p.id)).state;
  s = resolveRound(s);
  const r = s.round - 1;
  const evs = s.players.flatMap(p => (s.reports[p.id]?.events ?? []).filter(e => e.kind !== 'grew' && /battle|attack|captur|famine|starv|age|pact|alliance|Throne|rebel|lost|conquer/i.test(e.kind + e.text)).map(e => `[${p.id}] ${e.text}`));
  if (verbose && (r % 5 === 0 || evs.length && verbose > 1)) { console.log(`r${r}: ${summ()}`); if (verbose>1) for (const e of evs.slice(0,6)) console.log('   ', e.slice(0,160)); }
}
console.log('END', s.winner?.reason, 'round', s.round, 'winner', s.winner?.players, 'firstPvp', s.stats.firstPvpBattle, 'captures', s.stats.captures);
console.log(summ());
const wild = Object.values(s.provinces).filter(v=>v.owner==='neutral').length;
console.log('wild left', wild, 'of', total);
