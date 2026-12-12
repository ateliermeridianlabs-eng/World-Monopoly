import { describe, expect, it } from 'vitest';
import { CROWN_MAP } from '../src/war/data';
import { createGame, resolveRound, submitOrders, viewFor } from '../src/war/engine';
import { planOrders, planFromView } from '../src/war/bot';
import { playGame } from '../scripts/war-sim';
import type { WarState } from '../src/war/types';

const seats = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `Bot ${i + 1}`, kind: 'bot' as const }));

describe('war bots', () => {
  it('plan from the fog view with either call shape and end with Ready', () => {
    const s = createGame(seats(10), 11, { map: CROWN_MAP! });
    const a = planOrders(s, 'p1');
    const b = planOrders(viewFor(s, 'p1'), s);
    const c = planFromView(viewFor(s, 'p1'));
    expect(a.at(-1)).toEqual({ type: 'ready' });
    expect(b).toEqual(a);
    expect(c).toEqual(a);
  });

  it('give no invalid orders over 3 full games, and use pacts, alliances, ships, isles and aircraft', () => {
    const games = [101, 202, 303].map((seed) => playGame(seed, 10));
    for (const g of games) expect(g.invalid, g.invalidSamples.join('\n')).toBe(0);
    const sum = (k: 'pacts' | 'alliances' | 'islesTaken' | 'peakShips' | 'peakPlanes') => games.reduce((n, g) => n + g[k], 0);
    expect(sum('pacts')).toBeGreaterThan(0);
    expect(sum('alliances')).toBeGreaterThan(0);
    expect(sum('islesTaken')).toBeGreaterThan(0);
    expect(sum('peakShips')).toBeGreaterThan(0);
    expect(sum('peakPlanes')).toBeGreaterThan(0);
  }, 60_000);

  it('finish a 10-bot game with a winner', () => {
    const g = playGame(404, 10);
    expect(g.winner.length).toBeGreaterThan(0);
    expect(g.reason).not.toBe('unfinished');
    expect(g.rounds).toBeGreaterThan(20);
  }, 30_000);

  it('never break a pact', () => {
    let s: WarState = createGame(seats(10), 505, { map: CROWN_MAP! });
    // Every neighbour pair signs a long pact at the start; bots must keep them all.
    const ids = s.players.map((p) => p.id);
    for (let i = 0; i < ids.length; i++) s.diplomacy.pacts.push({ a: ids[i], b: ids[(i + 1) % ids.length], until: 999 });
    let betrayals = 0;
    while (!s.winner && s.round < 80) {
      for (const p of s.players) s = submitOrders(s, p.id, planOrders(s, p.id)).state;
      s = resolveRound(s);
      betrayals += s.news.filter((n) => n.kind === 'betrayal').length;
    }
    expect(betrayals).toBe(0);
    expect(Object.values(s.diplomacy.marks).every((m) => m.traitorUntil === 0)).toBe(true);
  }, 60_000);
});
