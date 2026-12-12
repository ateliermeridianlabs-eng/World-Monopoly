// Debug: what holds bots back from each age-up (rounds spent per reason). npx tsx scripts/war-blockers.ts [games]
import { CROWN_MAP } from '../src/war/data';
import { createGame, resolveRound, submitOrders, ageCheck, ageCost } from '../src/war/engine';
import { planOrders } from '../src/war/bot';
const games = Number(process.argv[2] ?? 2);
const tally: Record<string, number> = {};
for (let g = 0; g < games; g++) {
  let s = createGame(Array.from({ length: 10 }, (_, i) => ({ name: `B${i}`, kind: 'bot' as const })), 7000 + g, { map: CROWN_MAP! });
  while (!s.winner) {
    for (const p of s.players) s = submitOrders(s, p.id, planOrders(s, p.id)).state;
    for (const p of s.players) {
      if (p.age >= 5 || s.queues.landmark.some((j) => j.player === p.id)) continue;
      let why = ageCheck(s, p.id);
      if (!why) why = 'cost ' + Object.entries(ageCost(s, p.id)).filter(([r, v]) => (p.stock as any)[r] < (v as number)).map(([r]) => r).join('+');
      why = why.replace(/\(you have \d+\)/, '').replace(/\d+ people/, 'people').replace(/\d+ provinces/, 'provinces');
      const k = `age${p.age}: ${why}`;
      tally[k] = (tally[k] ?? 0) + 1;
    }
    s = resolveRound(s);
  }
}
for (const [k, v] of Object.entries(tally).sort((a, b) => b[1] - a[1]).slice(0, 30)) console.log(String(Math.round(v / games / 10 * 10) / 10).padStart(6), k);
