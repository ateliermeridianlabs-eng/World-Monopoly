// Placeholder until the bots package rewrites this script with real bots: npm run war-sim -- [games] [players]
// Runs games where every seat only presses Ready, to check that the engine finishes games and how fast.
import { readFileSync } from 'node:fs';
import { CROWN_MAP, normalizeMap } from '../src/war/data';
import { createGame, resolveRound } from '../src/war/engine';

const [games = 3, players = 10] = process.argv.slice(2).map(Number);
const map = CROWN_MAP ?? normalizeMap(JSON.parse(readFileSync(new URL('../tests/fixtures/war-mini-map.json', import.meta.url), 'utf8')), 'mini')!;
const seats = Math.min(players, map.homelands.length);
const t0 = Date.now();
for (let g = 0; g < games; g++) {
  let s = createGame(Array.from({ length: seats }, (_, i) => ({ name: `Bot ${i + 1}`, kind: 'bot' as const })), 1000 + g, { map });
  while (!s.winner && s.round <= s.roundLimit + 1) s = resolveRound(s);
  console.log(`game ${g + 1}: ended round ${s.round}, ${s.winner?.reason ?? 'unfinished'}, population ${s.players.map((p) => p.population).join('/')}`);
}
console.log(`${games} games, ${seats} seats on ${map.id}, ${((Date.now() - t0) / games).toFixed(0)} ms/game`);
