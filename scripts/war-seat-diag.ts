// Seat fairness diagnostics: npx tsx scripts/war-seat-diag.ts [games] [seed]
// Per seat: wins, capital lost, final provinces, Empire round, wars declared on it, and its homeland variants.
import { CROWN_MAP } from '../src/war/data';
import { createGame, resolveRound, submitOrders } from '../src/war/engine';
import { planOrders } from '../src/war/bot';
import type { WarState } from '../src/war/types';

const [gamesArg = '40', seedArg = '7'] = process.argv.slice(2);
const N = 10;
const agg = Array.from({ length: N }, () => ({ wins: 0, capLost: 0, prov: 0, empire: 0, empireN: 0, warsOn: 0, warsBy: 0, prov40: 0, pop40: 0, age40: 0, throne: 0 }));
for (let g = 0; g < Number(gamesArg); g++) {
  let s: WarState = createGame(Array.from({ length: N }, (_, i) => ({ name: `B${i}`, kind: 'bot' as const, difficulty: 'normal' as const })), Number(seedArg) * 1000 + g, { map: CROWN_MAP!, pace: 'standard' });
  const lost = new Set<string>();
  const seenWar = new Set<string>();
  while (!s.winner && s.round <= s.roundLimit + 1) {
    for (const p of s.players) s = submitOrders(s, p.id, planOrders(s, p.id)).state;
    for (const p of s.players) for (const o of s.orders[p.id] ?? []) if (o.type === 'declareWar') { const k = `${p.id}>${o.target}`; if (!seenWar.has(k)) { seenWar.add(k); agg[+p.id.slice(1) - 1].warsBy++; agg[+o.target.slice(1) - 1].warsOn++; } }
    s = resolveRound(s);
    for (const [i, p] of s.players.entries()) {
      if (s.provinces[p.homeCapital].owner !== p.id && !lost.has(p.id) && s.provinces[p.homeCapital].owner !== 'neutral') { lost.add(p.id); agg[i].capLost++; }
      if (s.round === 41) { agg[i].prov40 += Object.values(s.provinces).filter((x) => x.owner === p.id).length; agg[i].pop40 += p.population; agg[i].age40 += p.age; }
    }
    const th = s.provinces['throne']?.owner;
    if (th && th.startsWith('p')) agg[+th.slice(1) - 1].throne++;
  }
  for (const w of s.winner?.players ?? []) agg[+w.slice(1) - 1].wins += 1 / s.winner!.players.length;
  for (const [i, p] of s.players.entries()) agg[i].prov += Object.values(s.provinces).filter((x) => x.owner === p.id).length;
  console.error(`game ${g} ${s.winner?.reason} ${s.winner?.players}`);
}
const G = Number(gamesArg);
console.log('seat wins capLost prov@41 pop@41 age@41 finalProv warsOn warsBy throneRounds');
agg.forEach((a, i) => console.log([i + 1, a.wins.toFixed(1), a.capLost, (a.prov40 / G).toFixed(1), (a.pop40 / G).toFixed(1), (a.age40 / G).toFixed(2), (a.prov / G).toFixed(1), a.warsOn, a.warsBy, a.throne].join('\t')));
