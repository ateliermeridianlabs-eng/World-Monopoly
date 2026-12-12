// War layer: tribes, dens and the Crown garrison (spec 11). Tribes never move and never raid; they defend and
// regrow while their province is unowned. Initial placement happens in the core engine (state.ts createGame).
import { WAR } from '../data';
import type { Cost, Resource, TribeKind, TribeState, WarState } from '../types';
import type { RoundContext } from './context';
import { randomInt } from '../../engine/rng';
import { paceRound } from './state';

type TribeRule = { count: number; attack?: number; defense?: number; regrowEvery: number; max?: number; maxPerEra?: number; stopsInReckoning?: boolean; reward: Record<string, number>; randomFrom?: string[] };
export const tribeRule = (kind: TribeKind): TribeRule => (WAR.tribes as unknown as Record<TribeKind, TribeRule>)[kind];

/** Attack and defense of one warrior of this tribe in the current world era. */
export function tribeStrength(s: WarState, tribe: TribeState): { attack: number; defense: number } {
  const t = WAR.tribes;
  if (tribe.kind === 'den') return { attack: t.den.attack, defense: t.den.defense };
  if (tribe.kind === 'camp') return { attack: t.camp.attack, defense: t.camp.defense };
  const v = t.eraStrengthBase + s.era;
  return { attack: v, defense: v };
}

/** Most warriors this tribe can regrow to. */
export function tribeMax(s: WarState, tribe: TribeState): number {
  const r = tribeRule(tribe.kind);
  if (r.maxPerEra) return Math.max(r.count, r.maxPerEra * s.era);
  return r.max ?? r.count;
}

/** Reward for clearing a tribe (random basic resource for march camps, drawn from the seeded RNG). */
export function tribeReward(s: WarState, kind: TribeKind): Cost {
  const r = tribeRule(kind);
  const out: Cost = {};
  for (const [k, v] of Object.entries(r.reward)) {
    if (k === 'random') {
      const from = (r.randomFrom ?? ['food', 'wood', 'stone']) as Resource[];
      const res = from[randomInt(s, from.length)];
      out[res] = (out[res] ?? 0) + v;
    } else out[k as Resource] = (out[k as Resource] ?? 0) + v;
  }
  return out;
}

/** Upkeep step: regrow garrisons (unowned provinces only; the Throne stops in the Reckoning). */
export function growTribes(s: WarState, ctx: RoundContext): void {
  void ctx;
  const reckoning = s.round >= paceRound(s, WAR.reckoning.fromRound);
  for (const id of Object.keys(s.tribes).sort()) {
    const t = s.tribes[id];
    const r = tribeRule(t.kind);
    if (!r.regrowEvery) continue;
    if (s.provinces[id]?.owner !== 'neutral') continue;
    if (reckoning && r.stopsInReckoning) continue;
    const every = paceRound(s, r.regrowEvery);
    if (s.round - t.lastGrowth < every) continue;
    t.lastGrowth = s.round;
    if (t.count < tribeMax(s, t)) t.count++;
  }
}
