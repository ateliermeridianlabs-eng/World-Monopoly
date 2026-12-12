// Shared helpers for the war layer tests (mini-map fixture: 4 homelands, 77 provinces).
import { readFileSync } from 'node:fs';
import { expect } from 'vitest';
import { normalizeMap } from '../src/war/data';
import { createGame, resolveRound, submitOrders } from '../src/war/engine';
import { createContext } from '../src/war/engine/context';
import { setWar } from '../src/war/engine/diplomacy';
import { addUnit } from '../src/war/engine/state';
import { seasonOf } from '../src/war/engine/season';
import type { MapDef, Order, PlayerSetup, Unit, UnitType, WarState } from '../src/war/types';

export const MAP = normalizeMap(JSON.parse(readFileSync(new URL('./fixtures/war-mini-map.json', import.meta.url), 'utf8')), 'mini') as MapDef;
export const seats = (n: number): PlayerSetup[] => Array.from({ length: n }, (_, i) => ({ name: `P${i + 1}`, kind: 'human' }));
export const game = (n = 2, seed = 7) => createGame(seats(n), seed, { map: MAP });
export const me = (s: WarState, id = 'p1') => s.players.find((p) => p.id === id)!;

/** Give a province to a player (clears any tribe). */
export function own(s: WarState, province: string, id = 'p1') {
  s.provinces[province].owner = id;
  delete s.tribes[province];
}

/** Put units on the map that can move this round. */
export function put(s: WarState, owner: string, type: UnitType, at: string, n = 1): Unit[] {
  return Array.from({ length: n }, () => addUnit(s, type, owner, at, s.round));
}

export function setRound(s: WarState, round: number) {
  s.round = round;
  s.season = seasonOf(round);
}

export function war(s: WarState, a: string, b: string) {
  setWar(s, a, b);
}

/** Submit orders (asserting they are all accepted) and resolve the round. */
export function play(s: WarState, orders: Record<string, Order[]> = {}, strict = true): WarState {
  for (const [pid, list] of Object.entries(orders)) {
    const r = submitOrders(s, pid, list);
    if (strict) expect(r.errors.map((e) => e.error)).toEqual([]);
    s = r.state;
  }
  return resolveRound(s);
}

export const ctxFor = (s: WarState) => createContext(s);
export const unitsAt = (s: WarState, at: string, owner?: string) => s.units.filter((u) => u.at === at && (!owner || u.owner === owner));
export const ids = (units: Unit[]) => units.map((u) => u.id);
export const newsText = (s: WarState) => s.news.map((n) => n.text).join('\n');
