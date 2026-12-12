// Newcomer stress test: how does a player who plays badly fare against Normal bots?
// npm run war-novice -- [games] [seed]. Seat 1 plays as each "novice" profile below, the other 9 seats are Normal bots.
// This is a proxy for a first-time human, not a substitute for a real playtest.
import { CROWN_MAP } from '../src/war/data';
import { createGame, resolveRound, submitOrders } from '../src/war/engine';
import { planOrders } from '../src/war/bot';
import type { Difficulty, WarState } from '../src/war/types';

type Profile = { id: string; label: string; difficulty: Difficulty; act: (s: WarState, round: number, rnd: () => number) => 'bot' | 'none' | 'half' };
const PROFILES: Profile[] = [
  { id: 'idle', label: 'Idle: never gives an order (only presses Ready)', difficulty: 'normal', act: () => 'none' },
  { id: 'sleepy', label: 'Occasional: plays sensibly one round in three, idle otherwise', difficulty: 'normal', act: (_s, r) => (r % 3 === 0 ? 'bot' : 'none') },
  { id: 'sloppy', label: 'Half-right: every round, half of the sensible orders are missed', difficulty: 'normal', act: () => 'half' },
  { id: 'easy', label: 'Easy bot in seat 1', difficulty: 'easy', act: () => 'bot' },
  { id: 'normal', label: 'Normal bot in seat 1 (baseline)', difficulty: 'normal', act: () => 'bot' },
];

function rng(seed: number) { let x = seed >>> 0 || 1; return () => ((x ^= x << 13), (x ^= x >>> 17), (x ^= x << 5), (x >>> 0) / 2 ** 32); }

interface Out { starvedBy20: number; starvedTotal: number; land20: number; land45: number; landEnd: number; age20: number; age45: number; ageEnd: number; capitalLostRound: number | null; rank: number; won: boolean; rebel: boolean }

function play(profile: Profile, seed: number): Out {
  const map = CROWN_MAP!;
  let s: WarState = createGame(Array.from({ length: 10 }, (_, i) => ({ name: `P${i + 1}`, kind: 'bot' as const, difficulty: i === 0 ? profile.difficulty : 'normal' })), seed, { map, pace: 'standard' });
  const r = rng(seed * 7 + 3);
  const o: Out = { starvedBy20: 0, starvedTotal: 0, land20: 0, land45: 0, landEnd: 0, age20: 0, age45: 0, ageEnd: 0, capitalLostRound: null, rank: 0, won: false, rebel: false };
  const land = () => Object.values(s.provinces).filter((p) => p.owner === 'p1').length;
  while (!s.winner && s.round <= s.roundLimit + 1) {
    for (const p of s.players) {
      let orders = planOrders(s, p.id);
      if (p.id === 'p1') {
        const mode = profile.act(s, s.round, r);
        if (mode === 'none') orders = [];
        else if (mode === 'half') orders = orders.filter(() => r() < 0.5);
      }
      s = submitOrders(s, p.id, orders).state;
    }
    s = resolveRound(s);
    const me = s.players[0];
    if (s.reports.p1?.starved > 0) { o.starvedTotal++; if (s.round <= 21) o.starvedBy20++; }
    if (s.round === 21) { o.land20 = land(); o.age20 = me.age; }
    if (s.round === 46) { o.land45 = land(); o.age45 = me.age; }
    if (o.capitalLostRound === null && s.provinces[me.homeCapital].owner !== 'p1') o.capitalLostRound = s.round - 1;
  }
  const me = s.players[0];
  o.landEnd = land(); o.ageEnd = me.age; o.rebel = me.rebel;
  o.won = !!s.winner?.players.includes('p1');
  o.rank = 1 + s.players.filter((p) => p.score > me.score).length;
  return o;
}

const med = (xs: number[]) => { const a = [...xs].sort((x, y) => x - y); return a.length % 2 ? a[(a.length - 1) / 2] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2; };
const avg = (xs: number[]) => (xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(1);
const pct = (n: number, d: number) => `${Math.round((100 * n) / d)}%`;

const [gamesArg = '20', seedArg = '11', only] = process.argv.slice(2);
const games = Number(gamesArg), seed0 = Number(seedArg);
console.log(`| Seat 1 plays as | Starved rounds by r20 (avg) | Land r20 / r45 / end (median) | Age r20 / r45 / end (median) | Capital lost | Lost capital by r45 | Rebel at end | Final rank (median of 10) | Won |`);
console.log(`|---|---|---|---|---|---|---|---|---|`);
for (const p of PROFILES.filter((x) => !only || x.id === only)) {
  const res: Out[] = [];
  for (let g = 0; g < games; g++) res.push(play(p, seed0 * 1000 + g));
  const lost = res.filter((x) => x.capitalLostRound !== null);
  console.log(`| ${p.label} | ${avg(res.map((x) => x.starvedBy20))} | ${med(res.map((x) => x.land20))} / ${med(res.map((x) => x.land45))} / ${med(res.map((x) => x.landEnd))} | ${med(res.map((x) => x.age20))} / ${med(res.map((x) => x.age45))} / ${med(res.map((x) => x.ageEnd))} | ${pct(lost.length, games)} | ${pct(lost.filter((x) => x.capitalLostRound! <= 45).length, games)} | ${pct(res.filter((x) => x.rebel).length, games)} | ${med(res.map((x) => x.rank))} | ${pct(res.filter((x) => x.won).length, games)} |`);
}
