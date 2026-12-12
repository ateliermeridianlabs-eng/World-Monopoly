// Debug: trace one bot through a game. npx tsx scripts/war-trace.ts [seed] [player] [rounds]
import { CROWN_MAP } from '../src/war/data';
import { createGame, resolveRound, submitOrders, shelter, ageCheck, ageCost } from '../src/war/engine';
import { planOrders } from '../src/war/bot';
const [seed = 1, pi = 1, rounds = 40] = process.argv.slice(2).map(Number);
let s = createGame(Array.from({ length: 10 }, (_, i) => ({ name: `B${i}`, kind: 'bot' as const })), seed, { map: CROWN_MAP! });
const id = `p${pi}`;
while (!s.winner && s.round <= rounds) {
  let mine: any[] = [];
  for (const p of s.players) { const o = planOrders(s, p.id); if (p.id === id) mine = o; s = submitOrders(s, p.id, o).state; }
  s = resolveRound(s);
  const p = s.players.find((x) => x.id === id)!;
  const prov = Object.entries(s.provinces).filter(([, v]) => v.owner === id);
  const st = Object.entries(p.stock).filter(([, v]) => v).map(([k, v]) => `${k[0]}${Math.round(v)}`).join(' ');
  const lab = Object.entries(p.labor).filter(([, v]) => v).map(([k, v]) => `${k[0]}${v}`).join('');
  const units = s.units.filter((u) => u.owner === id).map((u) => u.type[0] + u.type[1]).join('');
  const ords = mine.filter((o) => o.type !== 'ready' && o.type !== 'setLabor').map((o) => o.type === 'build' ? `B:${o.building}` : o.type === 'train' ? `T:${o.unit}x${o.count}` : o.type === 'move' ? `M>${o.to.replace(/^[a-z]+-/, '')}` : o.type).join(',');
  const why = ageCheck(s, id) ?? ('cost ' + Object.entries(ageCost(s, id)).filter(([r, v]) => (p.stock as any)[r] < (v as number)).map(([r, v]) => r + (v as number)).join(' '));
  console.log(`r${s.round - 1} {${why}} a${p.age} pop${p.population} sh${shelter(s, id)} prov${prov.length} [${st}] L:${lab} U:${units} | ${ords} | ${s.reports[id].events.filter((e) => e.kind !== 'grew').map((e) => e.text).join('; ').slice(0, 200)}`);
}
