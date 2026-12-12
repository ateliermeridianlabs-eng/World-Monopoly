// WAR LAYER (P3) STUB. Created by the core engine package with the agreed signatures; the war layer package owns
// and replaces this file. Spec section 10: land, sea, landings, air; attacks start battles via combat.ts.
// Claiming wild land is NOT done here: the core engine's claim step (economy.ts resolveClaims) runs right after
// movement and claims any wild province where a player's claiming unit stands.
import { mapIndex } from '../data';
import { NEUTRAL } from '../types';
import type { Order, WarState } from '../types';
import type { RoundContext } from './context';

type MoveOrder = Extract<Order, { type: 'move' }>;

/** Why this move order is illegal right now, or null. STUB: owned, ready land units, one hop, own or empty wild land. */
export function validateMove(s: WarState, playerId: string, order: MoveOrder): string | null {
  if (!order.units.length) return 'Pick at least one unit.';
  const idx = mapIndex(s.mapId);
  for (const id of order.units) {
    const u = s.units.find((x) => x.id === id);
    if (!u || u.owner !== playerId) return 'That unit is not yours.';
    if (u.readyRound > s.round) return 'New units cannot move on the round they appear.';
    if (!(idx.land.get(u.at) ?? []).includes(order.to)) return 'Too far: pick a bordering province.';
  }
  const owner = s.provinces[order.to]?.owner;
  if (owner !== NEUTRAL && owner !== playerId) return 'You are not at war with the owner.';
  if (s.tribes[order.to]) return 'Clearing tribes needs the war layer.';
  return null;
}

/** Every place the given units could move to or attack this round (for highlighting). STUB. */
export function legalDestinations(s: WarState, playerId: string, unitIds: number[]): string[] {
  const idx = mapIndex(s.mapId);
  const first = s.units.find((u) => u.id === unitIds[0]);
  if (!first) return [];
  return (idx.land.get(first.at) ?? []).filter((to) => validateMove(s, playerId, { type: 'move', units: unitIds, to }) === null);
}

/** Resolve every player's move orders in initiative order (battles included). STUB: plain moves only. */
export function resolveMovement(s: WarState, ctx: RoundContext): void {
  void ctx;
  for (const pid of s.initiative) {
    for (const o of s.orders[pid] ?? []) {
      if (o.type !== 'move' || validateMove(s, pid, o)) continue;
      for (const u of s.units) if (o.units.includes(u.id)) u.at = o.to;
    }
  }
}
