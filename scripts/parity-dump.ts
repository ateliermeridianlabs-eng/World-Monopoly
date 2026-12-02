// TS side of the Luau parity test (roblox/parity). Plays bot-only games and prints a
// per-step state digest; roblox/parity/harness.luau prints the same from the Luau engine
// and roblox/parity/compare.mjs diffs the two.
// Usage: npx tsx scripts/parity-dump.ts <firstSeed> <count> [turnCap]
// Keep the driver logic in sync with roblox/parity/harness.luau.
import { BOARD, ROLES, SECTIONS } from '../src/engine/data';
import { botAcceptsTrade, botStep } from '../src/engine/bot';
import { nextRandom, randomInt, shuffle } from '../src/engine/rng';
import {
  AIRPORTS, activePlayers, createGame, currentPlayer, endGameByNetWorth, executeTrade, flightFare, fly,
  levelOf, netWorth, ownedBy, sail, sailFare, seaRoutesFrom, sectionCities, sellBuilding, square, validateTrade,
} from '../src/engine/game';
import type { GameState } from '../src/engine/types';

const firstSeed = Number(process.argv[2] ?? 1);
const count = Number(process.argv[3] ?? 50);
const turnCap = Number(process.argv[4] ?? 400);

const out: string[] = [];
const fmt = (x: number | null | undefined) =>
  x === null || x === undefined ? '-' : Number.isInteger(x) ? String(x) : x.toFixed(6);

function fnv(str: string) {
  let h = 0x811c9dc5;
  for (const b of Buffer.from(str, 'utf8')) {
    h ^= b;
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function digest(s: GameState) {
  const players = s.players.map((p) => [p.cash, p.position, p.laps, p.lapProgress, p.bankrupt ? 1 : 0, p.skipNextTurn ? 1 : 0, p.skipAirportIncome ? 1 : 0].map((v) => fmt(v)).join(',')).join(';');
  const keys = (r: Record<number, number>) => Object.keys(r).map(Number).sort((a, b) => a - b).map((k) => `${k}:${fmt(r[k])}`).join(',');
  return [
    s.turn, s.current, s.phase, s.rng, s.dice ? s.dice.join('+') : '-', fmt(s.pendingBuy), s.canFly ? 1 : 0, s.canSail ? 1 : 0, fmt(s.winner),
    s.deck.join(','), players, keys(s.owners), keys(s.levels), s.lastEvent ? `${s.lastEvent.kind}/${s.lastEvent.title}` : '-',
    s.log.length, fnv(s.log.join('\n')),
  ].join('|');
}

for (let g = 0; g < count; g++) {
  const seed = firstSeed + g;
  const playerCount = 2 + (g % 5);
  const roundLimit = g % 3 === 0 ? 0 : g % 3 === 1 ? 30 : undefined;
  const roles = shuffle({ rng: seed * 7919 }, ROLES.map((r) => r.id)).slice(0, playerCount);
  const s = createGame(roles.map((roleId, i) => ({ name: `Bot ${i + 1}`, isBot: true, roleId })), seed, roundLimit);
  // Every 4th game starts rich so hotels, banker interest and big rents get exercised.
  const bonus = g % 4 === 3 ? 6000 : 0;
  for (const p of s.players) p.cash += bonus;
  // ...and each player starts with every city of one section, so hotels get built.
  if (bonus) s.players.forEach((p, k) => { for (const i of sectionCities(SECTIONS[k].id)) s.owners[i] = p.id; });
  const drv = { rng: (seed + 12345) | 0 };
  out.push(`GAME ${seed} players=${playerCount} roles=${roles.join(',')} limit=${fmt(s.roundLimit)} bonus=${bonus}`);
  out.push(`S0 ${digest(s)}`);
  let step = 0;
  while (s.phase !== 'gameOver') {
    if (s.turn > turnCap) {
      endGameByNetWorth(s);
      out.push(`CAP ${digest(s)}`);
      break;
    }
    if (s.phase === 'action') {
      const p = currentPlayer(s);
      const r = nextRandom(drv);
      if (r < 0.15) {
        const others = activePlayers(s).filter((o) => o.id !== p.id);
        const o = others[randomInt(drv, others.length)];
        const mine = ownedBy(s, p.id);
        const theirs = ownedBy(s, o.id);
        const give = mine.length && nextRandom(drv) < 0.7 ? [mine[randomInt(drv, mine.length)]] : [];
        const get = theirs.length && nextRandom(drv) < 0.7 ? [theirs[randomInt(drv, theirs.length)]] : [];
        const cash = randomInt(drv, 401) - 200;
        const t = { from: p.id, to: o.id, give, get, cash };
        const err = validateTrade(s, t);
        const accept = !err && botAcceptsTrade(s, t);
        out.push(`T ${p.id}>${o.id} give=${give.join(',')} get=${get.join(',')} cash=${cash} err=${err ?? '-'} accept=${accept ? 1 : 0}`);
        if (accept) executeTrade(s, t);
      } else if (r < 0.25 && s.canFly && square(p.position).type === 'airport') {
        const dests = AIRPORTS.filter((a) => a !== p.position);
        const dest = dests[randomInt(drv, dests.length)];
        const fare = flightFare(s, dest);
        out.push(`F ${p.id}>${dest} fare=${fmt(fare)}`);
        if (p.cash - fare >= 300) fly(s, dest);
      } else if (r < 0.25 && s.canSail && square(p.position).type === 'seaport') {
        const ways = seaRoutesFrom(p.position);
        const dest = ways[randomInt(drv, ways.length)].dest;
        const fare = sailFare(s, dest);
        out.push(`P ${p.id}>${dest} fare=${fmt(fare)}`);
        if (p.cash - fare >= 300) sail(s, dest);
      } else if (r < 0.3) {
        const developed = ownedBy(s, p.id).filter((i) => levelOf(s, i) > 0);
        if (developed.length) {
          const i = developed[randomInt(drv, developed.length)];
          out.push(`B ${p.id} sell=${i}`);
          sellBuilding(s, i);
        }
      }
    }
    botStep(s);
    step++;
    out.push(`S${step} ${digest(s)}`);
  }
  const w = s.players[s.winner!];
  out.push(`RESULT ${seed} winner=${w.id}:${w.roleId} rounds=${s.turn} steps=${step} ` +
    s.players.map((p) => `${p.roleId}=${fmt(p.cash)}/${fmt(netWorth(s, p))}${p.bankrupt ? '(B)' : ''}`).join(' '));
  for (const line of s.log) out.push(`L ${line}`);
}
// Fixed scenario: banker interest + double property tax at New Year (rare in bot games).
{
  const s = createGame([{ name: 'Banker', isBot: true, roleId: 'banker' }, { name: 'Other', isBot: true, roleId: 'landlord' }], 7, 0);
  const p = s.players[0];
  p.cash = 5000;
  p.position = BOARD.length - 1;
  for (const i of sectionCities(SECTIONS[0].id).slice(0, 3)) s.owners[i] = p.id;
  out.push('GAME scenario-interest');
  botStep(s);
  out.push(`S1 ${digest(s)}`);
  botStep(s);
  out.push(`S2 ${digest(s)}`);
  for (const line of s.log) out.push(`L ${line}`);
}
process.stdout.write(out.join('\n') + '\n');
