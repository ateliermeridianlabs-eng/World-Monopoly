// Bot simulation and balance report: npm run war-sim -- [games] [players] [pace] [seed]
// Plays full games with Normal bots on the Crown of Ten and prints the balance metrics from the build plan.
// JOBS=4 npm run war-sim -- 200 runs the games in 4 processes.
import { readFileSync } from 'node:fs';
import { CROWN_MAP, ECONOMY, UNITS, mapIndex, normalizeMap } from '../src/war/data';
import { createGame, resolveRound, submitOrders } from '../src/war/engine';
import { planOrders } from '../src/war/bot';
import type { Difficulty, PaceId, WarState } from '../src/war/types';

export interface GameStats {
  rounds: number;
  winner: string[];
  reason: string;
  ageRound: number[][]; // per player, round each age 2..5 was reached (or -1)
  diedEarly: boolean;
  starvationEvents: number;
  peakArmy: number[];
  firstPvp: number | null;
  capitalCaptured: boolean;
  captures: number;
  invalid: number;
  invalidSamples: string[];
  ms: number;
  /** Parts of the game the bots use: pacts and alliances formed, isles taken, peak ships and aircraft on the map. */
  pacts: number;
  alliances: number;
  islesTaken: number;
  peakShips: number;
  peakPlanes: number;
  /** Per seat at the end: score and provinces held. */
  finalScore: number[];
  finalProvinces: number[];
}

const mapIndexOf = (s: WarState) => mapIndex(s.mapId);
const NAMES = ['Ash', 'Bryn', 'Cael', 'Dara', 'Eske', 'Finn', 'Gale', 'Hale', 'Isa', 'Jory'];

export function playGame(seed: number, players = 10, pace: PaceId = 'standard', difficulty: Difficulty = 'normal', mapOverride?: NonNullable<typeof CROWN_MAP>): GameStats {
  const t0 = Date.now();
  const map = mapOverride ?? CROWN_MAP ?? normalizeMap(JSON.parse(readFileSync(new URL('../tests/fixtures/war-mini-map.json', import.meta.url), 'utf8')), 'mini')!;
  const seats = Math.min(players, map.homelands.length);
  let s: WarState = createGame(Array.from({ length: seats }, (_, i) => ({ name: NAMES[i], kind: 'bot' as const, difficulty })), seed, { map, pace });
  const ageRound = s.players.map(() => [-1, -1, -1, -1]);
  const peakArmy = s.players.map(() => 0);
  let starvationEvents = 0;
  let invalid = 0;
  const invalidSamples: string[] = [];
  let capitalCaptured = false;
  let diedEarly = false;
  const pactKeys = new Set<string>(), allianceKeys = new Set<string>();
  let peakShips = 0, peakPlanes = 0;
  const warOpen = Math.round(20 * (pace === 'quick' ? 2 / 3 : pace === 'epic' ? 4 / 3 : 1));
  while (!s.winner && s.round <= s.roundLimit + 1) {
    for (const p of s.players) {
      const orders = planOrders(s, p.id);
      const res = submitOrders(s, p.id, orders);
      s = res.state;
      invalid += res.errors.length;
      for (const e of res.errors) if (invalidSamples.length < 8) invalidSamples.push(`r${s.round} ${p.id} ${e.order.type}: ${e.error}`);
    }
    s = resolveRound(s);
    for (const pc of s.diplomacy.pacts) pactKeys.add(`${pc.a}-${pc.b}-${pc.until}`);
    for (const al of s.diplomacy.alliances) allianceKeys.add([...al.members].sort().join('+'));
    peakShips = Math.max(peakShips, s.units.filter((u) => UNITS[u.type].domain === 'sea').length);
    peakPlanes = Math.max(peakPlanes, s.units.filter((u) => UNITS[u.type].domain === 'air').length);
    for (const [i, p] of s.players.entries()) {
      for (let a = 2; a <= 5; a++) if (p.age >= a && ageRound[i][a - 2] < 0) ageRound[i][a - 2] = s.round;
      const army = s.units.filter((u) => u.owner === p.id && u.type !== 'chief' && u.type !== 'scout').length;
      peakArmy[i] = Math.max(peakArmy[i], army);
      if (s.reports[p.id]?.starved > 0) starvationEvents++;
      if (s.provinces[p.homeCapital].owner !== p.id && s.provinces[p.homeCapital].owner !== 'neutral') capitalCaptured = true;
      if (s.round <= warOpen && (p.rebel || p.population <= 0)) diedEarly = true;
    }
  }
  return {
    rounds: s.round,
    winner: s.winner?.players ?? [],
    reason: s.winner?.reason ?? 'unfinished',
    ageRound,
    diedEarly,
    starvationEvents,
    peakArmy,
    firstPvp: s.stats.firstPvpBattle,
    capitalCaptured,
    captures: s.stats.captures,
    invalid,
    invalidSamples,
    ms: Date.now() - t0,
    pacts: pactKeys.size,
    alliances: allianceKeys.size,
    islesTaken: Object.entries(s.provinces).filter(([id, v]) => mapIndexOf(s).province.get(id)?.region === 'isle' && v.owner !== 'neutral').length,
    peakShips,
    peakPlanes,
    finalScore: s.players.map((p) => p.score),
    finalProvinces: s.players.map((p) => Object.values(s.provinces).filter((v) => v.owner === p.id).length),
  };
}

const median = (xs: number[]) => {
  if (!xs.length) return NaN;
  const a = [...xs].sort((x, y) => x - y);
  return a.length % 2 ? a[(a.length - 1) / 2] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2;
};
const fmtR = (x: number) => (x >= 999 ? 'never' : String(x));
/** Each seat's mean of a per-seat stat, as percent above or below the table mean. */
function seatRel(games: GameStats[], seats: number, f: (g: GameStats) => number[]): string {
  const sums = new Array(seats).fill(0);
  for (const g of games) f(g).forEach((v, i) => { if (i < seats) sums[i] += v; });
  const mean = sums.reduce((a, b) => a + b, 0) / seats || 1;
  return sums.map((v, i) => `${i + 1}:${v >= mean ? '+' : ''}${Math.round((100 * (v - mean)) / mean)}`).join(' ');
}
const pct = (n: number, d: number) => `${Math.round((100 * n) / Math.max(1, d))}%`;

export function summarize(games: GameStats[], seats: number, roundLimit: number) {
  const ages = [0, 1, 2, 3].map((k) => games.flatMap((g) => g.ageRound.map((r) => (r[k] < 0 ? Infinity : r[k]))));
  const empireBy75 = games.flatMap((g) => g.ageRound.map((r) => r[3] >= 0 && r[3] <= Math.round(roundLimit * 75 / 90))).filter(Boolean).length;
  const players = games.length * seats;
  const armies = games.flatMap((g) => g.peakArmy);
  const pvp = games.map((g) => g.firstPvp).filter((x): x is number => x !== null);
  const conquestEnd = games.filter((g) => (g.reason === 'throne' || g.reason === 'domination') && g.rounds < roundLimit).length;
  const wins = new Array(seats).fill(0);
  for (const g of games) for (const w of g.winner) wins[Number(w.slice(1)) - 1] += 1 / g.winner.length;
  const fmt = (x: number) => (Number.isFinite(x) ? String(x) : 'never');
  return {
    'Median round Village / Town / Kingdom / Empire': ages.map((a) => fmt(median(a))).join(' / '),
    'Bots reaching Empire by round 75': pct(empireBy75, players),
    'Games where a bot dies out before round 20': pct(games.filter((g) => g.diedEarly).length, games.length),
    'Starvation events per game': (games.reduce((n, g) => n + g.starvationEvents, 0) / games.length).toFixed(1),
    'Peak military units per player, median / max': `${median(armies)} / ${Math.max(...armies)}`,
    'First player-vs-player battle, median round': `${fmt(median(pvp))} (${pvp.length} of ${games.length} games had one)`,
    'Games with a capital captured': pct(games.filter((g) => g.capitalCaptured).length, games.length),
    'Games ended by Throne or Domination before the last round': pct(conquestEnd, games.length),
    'Unfinished games': String(games.filter((g) => g.reason === 'unfinished').length),
    'Win reasons': Object.entries(games.reduce((m, g) => ({ ...m, [g.reason]: (m[g.reason] ?? 0) + 1 }), {} as Record<string, number>)).map(([k, v]) => `${k} ${v}`).join(', '),
    'Seat win share': wins.map((w, i) => `${i + 1}:${pct(w, games.length)}`).join(' '),
    'Max seat win share': pct(Math.max(...wins), games.length),
    'Seat score vs table mean (end of game), percent': seatRel(games, seats, (g) => g.finalScore),
    'Seat provinces vs table mean (end of game), percent': seatRel(games, seats, (g) => g.finalProvinces),
    'Age reached per seat, median Town / Kingdom round': Array.from({ length: seats }, (_, i) => `${i + 1}:${fmtR(median(games.map((g) => (g.ageRound[i][1] < 0 ? 999 : g.ageRound[i][1]))))}/${fmtR(median(games.map((g) => (g.ageRound[i][2] < 0 ? 999 : g.ageRound[i][2]))))}`).join(' '),
    'Run time per game': `${(games.reduce((n, g) => n + g.ms, 0) / games.length / 1000).toFixed(2)} s`,
    'Invalid bot orders': String(games.reduce((n, g) => n + g.invalid, 0)),
    'Pacts signed / alliance line-ups formed, per game': `${(games.reduce((n, g) => n + g.pacts, 0) / games.length).toFixed(1)} / ${(games.reduce((n, g) => n + g.alliances, 0) / games.length).toFixed(1)}`,
    'Isles held at the end, per game': (games.reduce((n, g) => n + g.islesTaken, 0) / games.length).toFixed(1),
    'Peak ships / aircraft on the map, median': `${median(games.map((g) => g.peakShips))} / ${median(games.map((g) => g.peakPlanes))}`,
  };
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop()!);
if (isMain) {
  const [gamesArg = '10', playersArg = '10', paceArg = 'standard', seedArg = '1'] = process.argv.slice(2);
  const games = Number(gamesArg), players = Number(playersArg), pace = paceArg as PaceId, seed0 = Number(seedArg);
  // JOBS=4 splits the games over 4 processes (same seeds, same results, faster). SHARD=i/n is set for the children.
  const jobs = Number(process.env.JOBS ?? 1);
  const [shard, shards] = (process.env.SHARD ?? '0/1').split('/').map(Number);
  const out: GameStats[] = [];
  if (jobs > 1 && !process.env.SHARD) {
    const { spawn } = await import('node:child_process');
    const runs = Array.from({ length: jobs }, (_, i) => new Promise<GameStats[]>((res, rej) => {
      const c = spawn(process.execPath, [...process.execArgv, process.argv[1], ...process.argv.slice(2)], { env: { ...process.env, SHARD: `${i}/${jobs}`, VERBOSE: '' }, stdio: ['ignore', 'pipe', 'inherit'] });
      let buf = '';
      c.stdout.on('data', (d) => (buf += d));
      c.on('exit', (code) => (code === 0 || code === 1 ? res(JSON.parse(buf.slice(buf.indexOf('@@JSON@@') + 8))) : rej(new Error(`shard ${i} failed`))));
    }));
    for (const r of await Promise.all(runs)) out.push(...r);
  } else for (let g = shard; g < games; g += shards) {
    const st = playGame(seed0 * 1000 + g, players, pace);
    out.push(st);
    if (process.env.VERBOSE) {
      console.log(`game ${g + 1}: ${st.reason} r${st.rounds} winner ${st.winner.join(',')} pvp ${st.firstPvp} caps ${st.captures} ages ${st.ageRound.map((r) => r.map((x) => (x < 0 ? '-' : x)).join('/')).join(' ')} army ${st.peakArmy.join(',')} ${st.ms}ms`);
      for (const e of st.invalidSamples) console.log('  invalid', e);
    }
  }
  if (process.env.SHARD) {
    process.stdout.write('@@JSON@@' + JSON.stringify(out));
    process.exit(0);
  }
  const limit = ECONOMY.paces[pace].rounds;
  const sum = summarize(out, Math.min(players, 10), limit);
  console.log(`\n${games} games, ${players} Normal bots, ${pace} pace`);
  for (const [k, v] of Object.entries(sum)) console.log(`${k.padEnd(60)} ${v}`);
  // CI smoke run: fail on any invalid bot order or unfinished game.
  const invalid = out.reduce((n, g) => n + g.invalid, 0), unfinished = out.filter((g) => g.reason === 'unfinished').length;
  if (invalid || unfinished) {
    console.error(`FAIL: ${invalid} invalid bot orders, ${unfinished} unfinished games`);
    process.exit(1);
  }
}
