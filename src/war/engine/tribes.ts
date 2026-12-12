// WAR LAYER (P3) STUB. Created by the core engine package; the war layer package owns and replaces this file.
// Spec section 11: dens, march camps, Crown gates, isles, Throne garrisons and their regrowth.
// Initial placement happens in the core engine (state.ts createGame) from data/war/rules/war.json.
import { WAR } from '../data';
import type { TribeState, WarState } from '../types';
import type { RoundContext } from './context';

/** Attack and defense of one warrior of this tribe in the current world era. */
export function tribeStrength(s: WarState, tribe: TribeState): { attack: number; defense: number } {
  const t = WAR.tribes;
  if (tribe.kind === 'den') return { attack: t.den.attack, defense: t.den.defense };
  if (tribe.kind === 'camp') return { attack: t.camp.attack, defense: t.camp.defense };
  const v = t.eraStrengthBase + s.era;
  return { attack: v, defense: v };
}

/** Upkeep step: regrow garrisons. STUB: nothing. */
export function growTribes(_s: WarState, _ctx: RoundContext): void {}
