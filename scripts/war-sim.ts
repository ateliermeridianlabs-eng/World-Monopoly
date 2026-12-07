// Bot-vs-bot war games: npm run war-sim -- [games] [players] [roundLimit]
// Reports how games end, how long they run and how much fighting happens. Use it after changing data/war/rules.json.
import { runBots } from '../src/war/bot';
import { NATIONS } from '../src/war/data';
import { createWar } from '../src/war/engine';

const [games = 20, players = 4, limit = 120] = process.argv.slice(2).map(Number);
const reasons = new Map<string, number>();
const wins = new Map<string, number>();
let rounds = 0, captures = 0, battles = 0, units = 0, ages = 0;
const t0 = Date.now();
for (let g = 0; g < games; g++) {
  const order = NATIONS.map((n, i) => ({ n, k: (i * 7919 + g * 104729) % 97 })).sort((a, b) => a.k - b.k).map((x) => x.n);
  const setup = order.slice(0, players).map((n) => ({ name: n.name, nation: n.id, bot: true }));
  let s = createWar(setup, 1000 + g, limit);
  s = runBots(s, players * (limit + 2));
  const winner = s.players.find((p) => p.id === s.winner);
  const reason = (s.winReason ?? 'unfinished').replace(/\s*\(.*$/, '');
  reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
  if (winner) wins.set(winner.nation, (wins.get(winner.nation) ?? 0) + 1);
  rounds += s.round;
  captures += s.stats.captures;
  battles += s.stats.battles;
  if (g === 0) for (const p of s.players) console.log(`  game 1: ${p.name} provinces ${Object.values(s.provinces).filter((x) => x.owner === p.id).length}, units ${s.units.filter((u) => u.owner === p.id).length}, age ${p.age}, res ${JSON.stringify(p.res)}, tech ${JSON.stringify(p.tech)}`);
  units += s.units.length;
  ages += s.players.reduce((n, p) => n + p.age, 0) / s.players.length;
}
console.log(`${games} games, ${players} bots, round limit ${limit}, ${((Date.now() - t0) / games).toFixed(0)} ms/game`);
console.log('end:', Object.fromEntries(reasons));
console.log('wins by nation:', Object.fromEntries(wins));
console.log(`avg rounds ${(rounds / games).toFixed(1)}, captures logged ${(captures / games).toFixed(1)}, battles logged ${(battles / games).toFixed(1)}, units at end ${(units / games).toFixed(0)}, average age reached ${(ages / games).toFixed(1)}`);
