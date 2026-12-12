// WAR LAYER (P3) STUB. Created by the core engine package with the agreed signatures; the war layer package owns
// and replaces this file. Spec section 10: ten-sided die battles, terrain, walls, Chief, siege, tech.
import { UNITS } from '../data';
import type { BattleReport, Unit, WarState } from '../types';
import type { RoundContext } from './context';

export interface BattleInput {
  attacker: string; // player id
  units: Unit[]; // attacking units (already standing in `from`)
  at: string; // province or sea zone attacked
  from: string; // where the attackers came from (fall back here)
}

/**
 * Fight one battle and apply it to the state: remove losses, capture the province or tribe camp, loot, report.
 * STUB: attackers always fall back and nothing dies.
 */
export function fightBattle(s: WarState, ctx: RoundContext, input: BattleInput): BattleReport {
  const report: BattleReport = {
    at: input.at,
    attacker: input.attacker,
    defender: s.provinces[input.at]?.owner ?? 'neutral',
    attackerLost: [],
    defenderLost: [],
    rounds: 0,
    attackerWon: false,
    captured: false,
  };
  ctx.battle(report);
  return report;
}

/** Effective attack or defense of a unit in a place, with every modifier (for tooltips and odds). STUB: base values. */
export function unitStrength(_s: WarState, unit: Unit, side: 'attack' | 'defense', _at: string): number {
  return UNITS[unit.type][side];
}

/** Estimated attacker win chance (0..1) by simulating battles on a copy. STUB: 0.5. */
export function battleOdds(_s: WarState, _attacker: string, _unitIds: number[], _at: string, _samples = 200): number {
  return 0.5;
}
