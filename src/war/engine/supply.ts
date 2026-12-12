// WAR LAYER (P3) STUB. Created by the core engine package; the war layer package owns and replaces this file.
// Spec section 10: supply, attrition (season dependent), out-of-supply penalty.
import type { WarState } from '../types';
import type { RoundContext } from './context';

/** Is this place in supply for the player (own or allied province, or adjacent to one)? STUB: always. */
export function inSupply(_s: WarState, _playerId: string, _at: string): boolean {
  return true;
}

/** Upkeep step: attrition for land units outside supply. STUB: nothing. */
export function applySupply(_s: WarState, _ctx: RoundContext): void {}
