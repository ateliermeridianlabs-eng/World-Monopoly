// Bot API (spec 17). Bots decide from the fog-filtered PlayerView only.
//
//   planOrders(state, playerId)   -> Order[]   used by the local controller and the simulation
//   planOrders(view, state?)      -> Order[]   used by the online host (the state argument is ignored)
//   planFromView(view)            -> Order[]   the core planner
//
// The returned list always ends with { type: 'ready' }. Submit it with submitOrders(state, playerId, orders).
import { viewFor } from '../engine';
import type { Order, PlayerView, WarState } from '../types';
import { planFromView } from './planner';

export { planFromView };
export { personalityRules, difficultyRules } from './personality';

const isView = (x: unknown): x is PlayerView => !!x && typeof x === 'object' && 'me' in x && 'self' in x;

export function planOrders(a: WarState | PlayerView, b?: string | WarState): Order[] {
  if (isView(a)) return planFromView(a);
  if (typeof b !== 'string') throw new Error('planOrders(state, playerId) needs a player id.');
  return planFromView(viewFor(a, b));
}

/** Aliases for callers that look for these names. */
export const planBot = planOrders;
export const planTurn = planOrders;
