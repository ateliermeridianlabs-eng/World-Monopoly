// WAR LAYER (P3) STUB. Created by the core engine package; the war layer package owns and replaces this file.
// Spec section 14: Throne, Domination, the Reckoning; Leader mark.
import type { WarState } from '../types';
import type { RoundContext } from './context';

/** Checks step: update streaks, set s.winner. STUB: the Reckoning only (highest score at the last round). */
export function checkVictory(s: WarState, ctx: RoundContext): void {
  if (s.winner || s.round < s.roundLimit) return;
  const best = [...s.players].sort((a, b) => b.score - a.score || a.seat - b.seat)[0];
  s.winner = { players: [best.id], reason: 'reckoning', round: s.round };
  ctx.news({ kind: 'victory', text: `${best.name} wins the Reckoning.`, players: [best.id] });
}
