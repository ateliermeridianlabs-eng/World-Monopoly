// Runs bot-only games to check economy pacing.
// Usage: npm run simulate -- [games] [players] [turnCap] [seedOffset]
//   turnCap 0 = uncapped (games still running after 2000 rounds are stopped and counted as capped).
//   Add --json anywhere for one machine-readable line instead of the text report.
//   SIM_OVERRIDE='{"rules":{...},"roles":{"banker":{...}}}' deep-merges values into the loaded rules/roles
//   for this run only (handy for parameter sweeps; nothing is written to disk).
import { RULES, ROLES, roleById } from '../src/engine/data';
import { botStep } from '../src/engine/bot';
import { shuffle } from '../src/engine/rng';
import { activePlayers, createGame, endGameByNetWorth, levelOf, money, netWorth, ownedBy, square } from '../src/engine/game';

const json = process.argv.includes('--json');
const args = process.argv.slice(2).filter((a) => a !== '--json');
const games = Number(args[0] ?? 200);
const playerCount = Number(args[1] ?? 4);
const turnCapArg = Number(args[2] ?? 300);
const turnCap = turnCapArg > 0 ? turnCapArg : 2000;
const seedOffset = Number(args[3] ?? 0);

function merge(target: any, src: any) {
  for (const [k, v] of Object.entries(src)) {
    if (v && typeof v === 'object' && !Array.isArray(v) && target[k] && typeof target[k] === 'object') merge(target[k], v);
    else target[k] = v;
  }
}
if (process.env.SIM_OVERRIDE) {
  const o = JSON.parse(process.env.SIM_OVERRIDE);
  if (o.rules) merge(RULES, o.rules);
  for (const [id, patch] of Object.entries(o.roles ?? {})) merge(roleById.get(id)!, patch);
}

const lengths: number[] = [];
const firstBankrupt: number[] = [];
let capped = 0;
let bankruptcies = 0;
const wins = new Map<string, number>();
const dealt = new Map<string, number>();
const seatWins = new Array(playerCount).fill(0);
const CHECK_TURNS = [10, 25, 50, 75, 100];
const cashAt = new Map<number, number[]>();
const worthAt = new Map<number, number[]>();
const brokeAt = new Map<number, number[]>(); // share of live players under $200 cash
const levelAt = new Map<number, number[]>(); // avg building level of owned cities
// Money flows (from the game log) per live player per round, early game (rounds 1-20) and mid game (21-60).
const FLOW_WINDOWS = [[1, 20], [21, 60]] as const;
const flows = FLOW_WINDOWS.map(() => new Map<string, number>());
const flowPlayerRounds = FLOW_WINDOWS.map(() => 0);
const windowOf = (turn: number) => FLOW_WINDOWS.findIndex(([a, b]) => turn >= a && turn <= b);
const flowKind = (reason: string) =>
  reason.startsWith('rent') ? 'rent' : reason.startsWith('landing fee') ? 'landing fee' : reason.startsWith('flight') ? 'flight fare' : reason;
function recordFlows(w: number, lines: string[]) {
  const add = (k: string, n: number) => flows[w].set(k, (flows[w].get(k) ?? 0) + n);
  for (const l of lines) {
    let m = l.match(/ paid \$([\d,]+)(?: to .+?)? \((.+)\)\.$/);
    if (m) { add(`out: ${flowKind(m[2])}`, Number(m[1].replace(/,/g, ''))); continue; }
    if ((m = l.match(/collected \$([\d,]+) salary/))) { add('in: salary', Number(m[1].replace(/,/g, ''))); continue; }
    if ((m = l.match(/earned \$([\d,]+) interest/))) { add('in: interest', Number(m[1].replace(/,/g, ''))); continue; }
    if ((m = l.match(/ bought .+ for \$([\d,]+)\.$/))) { add('out: buy property', Number(m[1].replace(/,/g, ''))); continue; }
    if ((m = l.match(/ built .+ for \$([\d,]+) \+ \$([\d,]+) utility fees/))) {
      add('out: build', Number(m[1].replace(/,/g, '')));
      add('out: utility build fees (paid)', Number(m[2].replace(/,/g, '')));
    }
  }
}
let buyChances = 0;
let buysMade = 0;
const push = (m: Map<number, number[]>, k: number, v: number) => m.set(k, [...(m.get(k) ?? []), v]);

for (let g = seedOffset; g < seedOffset + games; g++) {
  const roles = shuffle({ rng: g * 7919 }, ROLES.map((r) => r.id)).slice(0, playerCount);
  const s = createGame(roles.map((roleId, i) => ({ name: `Bot ${i + 1}`, isBot: true, roleId })), 1000 + g, 0);
  for (const r of roles) dealt.set(r, (dealt.get(r) ?? 0) + 1);
  let firstOut: number | null = null;
  let lastTurn = 0;
  while (s.phase !== 'gameOver') {
    if (s.turn > turnCap) {
      capped++;
      endGameByNetWorth(s);
      break;
    }
    if (s.turn !== lastTurn) {
      lastTurn = s.turn;
      if (CHECK_TURNS.includes(s.turn)) {
        const live = activePlayers(s);
        push(cashAt, s.turn, live.reduce((a, p) => a + p.cash, 0) / live.length);
        push(worthAt, s.turn, live.reduce((a, p) => a + netWorth(s, p), 0) / live.length);
        push(brokeAt, s.turn, live.filter((p) => p.cash < 200).length / live.length);
        const cities = live.flatMap((p) => ownedBy(s, p.id).filter((i) => square(i).type === 'city'));
        if (cities.length) push(levelAt, s.turn, cities.reduce((a, i) => a + levelOf(s, i), 0) / cities.length);
      }
    }
    const pending = s.phase === 'action' ? s.pendingBuy : null;
    const w = windowOf(s.turn);
    if (w >= 0 && s.phase === 'roll') flowPlayerRounds[w]++;
    s.log.length = 0;
    botStep(s);
    if (w >= 0) recordFlows(w, s.log);
    if (pending !== null) {
      buyChances++;
      if (s.owners[pending] !== undefined) buysMade++;
    }
    if (firstOut === null && s.players.some((p) => p.bankrupt)) firstOut = s.turn;
  }
  lengths.push(s.turn);
  bankruptcies += s.players.filter((p) => p.bankrupt).length;
  if (firstOut !== null) firstBankrupt.push(firstOut);
  const w = s.players[s.winner!];
  wins.set(w.roleId, (wins.get(w.roleId) ?? 0) + 1);
  seatWins[w.id]++;
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const pct = (xs: number[], q: number) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length * q)];
const winRates = [...dealt].map(([r, d]) => [r, (wins.get(r) ?? 0) / d, d] as const).sort((a, b) => b[1] - a[1]);

if (json) {
  const at = (m: Map<number, number[]>) => Object.fromEntries([...m].map(([k, v]) => [k, +avg(v).toFixed(2)]));
  console.log(JSON.stringify({
    games, players: playerCount, cap: turnCapArg,
    median: pct(lengths, 0.5), p25: pct(lengths, 0.25), p75: pct(lengths, 0.75), avg: +avg(lengths).toFixed(1),
    cappedPct: +((capped / games) * 100).toFixed(1), firstBankrupt: +avg(firstBankrupt).toFixed(1),
    bankruptciesPerGame: +(bankruptcies / games).toFixed(2), buyRate: +(buysMade / buyChances).toFixed(3),
    cash: at(cashAt), worth: at(worthAt), broke: at(brokeAt), level: at(levelAt),
    wins: Object.fromEntries(winRates.map(([r, n]) => [r, +(n * 100).toFixed(1)])),
    seatWins: seatWins.map((n) => +((n / games) * 100).toFixed(1)),
    flows: FLOW_WINDOWS.map(([a, b], w) => ({ rounds: `${a}-${b}`, ...Object.fromEntries([...flows[w]].map(([k, v]) => [k, +(v / (flowPlayerRounds[w] || 1)).toFixed(1)])) })),
  }));
} else {
  console.log(`${games} games, ${playerCount} bots, turn cap ${turnCapArg > 0 ? turnCap : `none (safety stop at ${turnCap})`}`);
  console.log(`Game length (rounds): avg ${avg(lengths).toFixed(0)}, median ${pct(lengths, 0.5)} (p25 ${pct(lengths, 0.25)}, p75 ${pct(lengths, 0.75)})`);
  console.log(`Hit turn cap: ${capped} (${((capped / games) * 100).toFixed(0)}%)`);
  console.log(`First bankruptcy round: avg ${avg(firstBankrupt).toFixed(0)} (${firstBankrupt.length} games had one); bankruptcies per game ${(bankruptcies / games).toFixed(2)}`);
  console.log(`Unowned squares bought when landed on: ${((buysMade / buyChances) * 100).toFixed(0)}%`);
  for (const t of CHECK_TURNS) {
    if (!cashAt.has(t)) continue;
    console.log(`Round ${t}: avg cash ${money(avg(cashAt.get(t)!))}, net worth ${money(avg(worthAt.get(t)!))}, under $200 ${(avg(brokeAt.get(t)!) * 100).toFixed(0)}%, avg city level ${avg(levelAt.get(t) ?? []).toFixed(2)} (${cashAt.get(t)!.length} games)`);
  }
  console.log(`Win rate by role (fair share is ${((1 / playerCount) * 100).toFixed(0)}%, ±${(196 * Math.sqrt(((1 / playerCount) * (1 - 1 / playerCount)) / ((games * playerCount) / ROLES.length))).toFixed(0)} pts 95% noise):`);
  for (const [role, n, d] of winRates) console.log(`  ${role}: ${(n * 100).toFixed(0)}% of ${d} games`);
  FLOW_WINDOWS.forEach(([a, b], w) => {
    if (!flowPlayerRounds[w]) return;
    console.log(`Money flows per player-turn, rounds ${a}-${b} (cards with no logged amount are left out):`);
    for (const [k, v] of [...flows[w]].sort()) if (v / flowPlayerRounds[w] >= 0.5) console.log(`  ${k}: ${money(v / flowPlayerRounds[w])}`);
  });
  console.log(`Win rate by seat: ${seatWins.map((n, i) => `${i + 1}: ${((n / games) * 100).toFixed(0)}%`).join(', ')}`);
}
