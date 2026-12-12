// Orders: validation against projected stock, simultaneous submission (spec 2, 13).
// Validation and resolution share applyEconomyOrder, so an order accepted in planning does the same thing at
// resolution (unless another player's action got there first, e.g. market prices moved).
import { ECONOMY, RESOURCES, WAR, mapIndex } from '../data';
import type { Order, Resource, Stock, SubmitResult, WarState } from '../types';
import { buildCheck, cancelBuild, cancelCheck, startBuild } from './build';
import { researchCheck, spendResearch, startAge, startAgeCheck } from './ages';
import type { RoundContext } from './context';
import { dealCheck, trade, tradeCheck } from './market';
import { validateDiplomacy } from './diplomacy';
import { validateMove } from './movement';
import { canAfford, clone, costText, pay, playerById } from './state';
import { startTraining, trainCheck } from './train';

/** Orders that change the economy and are applied in the economy step (market trades run after the rest). */
export const ECONOMY_ORDERS = new Set<Order['type']>(['setLabor', 'setGrowth', 'build', 'cancelBuild', 'train', 'research', 'startAge', 'setCapital']);
export const MARKET_ORDERS = new Set<Order['type']>(['buy', 'sell']);
export const DIPLOMACY_ORDERS = new Set<Order['type']>(['declareWar', 'offerPeace', 'offerPact', 'offerAlliance', 'leaveAlliance', 'answer', 'offerDeal']);

function capitalCheck(s: WarState, playerId: string, province: string): string | null {
  const p = playerById(s, playerId);
  const ps = s.provinces[province];
  if (!ps || ps.owner !== playerId) return 'You do not own this province.';
  if (p.capital && s.provinces[p.capital]?.owner === playerId) return 'You already have a capital.';
  if (ps.buildings.includes('townHall')) return null;
  const cost = WAR.capitalLoss.newCapitalCost;
  if (!canAfford(p.stock, cost)) return `A new capital outside a settlement costs ${costText(cost)}.`;
  return null;
}

/** Why this order is illegal for the player right now, or null. Does not change the state. */
export function validateOrder(s: WarState, playerId: string, order: Order): string | null {
  const p = s.players.find((x) => x.id === playerId);
  if (!p) return 'Unknown player.';
  if (s.winner) return 'The game is over.';
  if (!order || typeof order !== 'object' || typeof (order as { type?: unknown }).type !== 'string') return 'Bad order.';
  switch (order.type) {
    case 'setLabor': {
      if (!order.labor || typeof order.labor !== 'object') return 'Bad labor plan.';
      for (const [r, v] of Object.entries(order.labor)) {
        if (!RESOURCES.includes(r as Resource)) return `Unknown resource ${r}.`;
        if (!Number.isInteger(v) || (v as number) < 0) return 'Worker counts must be whole numbers.';
      }
      return null;
    }
    case 'setGrowth':
      return typeof order.on === 'boolean' ? null : 'Bad growth setting.';
    case 'build':
      return buildCheck(s, playerId, order.province, order.building);
    case 'cancelBuild':
      return cancelCheck(s, playerId, order.job);
    case 'train':
      return trainCheck(s, playerId, order);
    case 'research':
      return researchCheck(s, playerId, order.track);
    case 'startAge':
      if (order.landmark !== 'A' && order.landmark !== 'B') return 'Pick landmark A or B.';
      return startAgeCheck(s, playerId);
    case 'buy':
    case 'sell':
      return tradeCheck(s, playerId, order.good, order.qty, order.type === 'buy');
    case 'move':
      if (!Array.isArray(order.units) || typeof order.to !== 'string') return 'Bad move.';
      if (!mapIndex(s.mapId).all.has(order.to)) return 'Unknown destination.';
      return validateMove(s, playerId, order);
    case 'offerDeal':
      return dealCheck(s, playerId, order.target, order.give, order.get);
    case 'answer': {
      const offer = s.diplomacy.offers.find((x) => x.id === order.offer);
      if (!offer || offer.to !== playerId) return 'No such offer.';
      if (offer.kind === 'deal' && order.accept && !canAfford(p.stock, offer.get ?? {})) return `You do not have ${costText(offer.get ?? {})}.`;
      return validateDiplomacy(s, playerId, order);
    }
    case 'declareWar':
    case 'offerPeace':
    case 'offerPact':
    case 'offerAlliance':
    case 'leaveAlliance':
      if ('target' in order && (order.target === playerId || !s.players.some((x) => x.id === order.target))) return 'Pick another player.';
      return validateDiplomacy(s, playerId, order);
    case 'setCapital':
      return capitalCheck(s, playerId, order.province);
    case 'ready':
      return null;
    default:
      return 'Unknown order.';
  }
}

/** Apply one economy or market order (planning projection and resolution). Returns an error instead of throwing. */
export function applyEconomyOrder(s: WarState, ctx: RoundContext | null, playerId: string, order: Order): string | null {
  const why = validateOrder(s, playerId, order);
  if (why) return why;
  const p = playerById(s, playerId);
  switch (order.type) {
    case 'setLabor':
      for (const r of RESOURCES) p.labor[r] = order.labor[r] ?? 0;
      break;
    case 'setGrowth':
      p.growth = order.on;
      break;
    case 'build':
      startBuild(s, playerId, order.province, order.building);
      break;
    case 'cancelBuild':
      cancelBuild(s, playerId, order.job);
      break;
    case 'train':
      startTraining(s, playerId, order);
      break;
    case 'research':
      spendResearch(s, playerId, order.track);
      ctx?.event(playerId, { kind: 'researched', text: `Researched ${ECONOMY.research.tracks[order.track].name} level ${p.tech[order.track]}.` });
      break;
    case 'startAge':
      startAge(s, playerId, order.landmark);
      if (ctx) {
        const job = s.queues.landmark.find((j) => j.player === playerId)!;
        ctx.news({ kind: 'landmark', text: `${p.name} started building a landmark (${job.roundsLeft} rounds).`, players: [playerId] });
      }
      break;
    case 'buy':
    case 'sell': {
      const gold = trade(s, playerId, order.good, order.qty, order.type === 'buy');
      ctx?.event(playerId, { kind: 'market', text: `${order.type === 'buy' ? 'Bought' : 'Sold'} ${order.qty} ${ECONOMY.resourceNames[order.good]} for ${gold} gold.` });
      break;
    }
    case 'setCapital': {
      const ps = s.provinces[order.province];
      if (!ps.buildings.includes('townHall')) pay(p.stock, WAR.capitalLoss.newCapitalCost);
      p.capital = order.province;
      ctx?.news({ kind: 'capital', text: `${p.name} moved the court to ${mapIndex(s.mapId).province.get(order.province)?.name}.`, players: [playerId] });
      break;
    }
    default:
      break;
  }
  return null;
}

/** Simulate the player's orders on a copy (in order). Other orders are only validated. */
function project(s: WarState, playerId: string, orders: Order[]) {
  const sim = clone(s);
  const accepted: Order[] = [];
  const errors: SubmitResult['errors'] = [];
  const movedUnits = new Set<number>();
  orders.forEach((order, index) => {
    let why: string | null;
    if (ECONOMY_ORDERS.has(order?.type) || MARKET_ORDERS.has(order?.type)) why = applyEconomyOrder(sim, null, playerId, order);
    else {
      why = validateOrder(sim, playerId, order);
      if (!why && order.type === 'move') {
        if (order.units.some((u) => movedUnits.has(u))) why = 'A unit already has a move order this round.';
        else order.units.forEach((u) => movedUnits.add(u));
      }
      if (!why && DIPLOMACY_ORDERS.has(order.type) && order.type !== 'answer' && order.type !== 'leaveAlliance') {
        const t = (order as { target: string }).target;
        if (accepted.some((o) => o.type === order.type && (o as { target?: string }).target === t)) why = 'Already ordered this round.';
      }
      if (!why && order.type === 'answer' && accepted.some((o) => o.type === 'answer' && o.offer === order.offer)) why = 'Already answered.';
    }
    if (why) errors.push({ index, order, error: why });
    else accepted.push(order);
  });
  return { sim, accepted, errors };
}

/** Stock left after the costs of these orders are reserved (gains from sales arrive at resolution). */
export function projectedStock(s: WarState, playerId: string, orders: Order[]): Stock {
  const { sim } = project(s, playerId, orders.filter((o) => o?.type !== 'sell'));
  return { ...playerById(sim, playerId).stock };
}

/**
 * Store a player's planned orders for this round, replacing earlier ones. Invalid orders are dropped and
 * reported. A 'ready' order marks the player ready. Returns a new state.
 */
export function submitOrders(state: WarState, playerId: string, orders: Order[]): SubmitResult {
  const s = clone(state);
  if (!s.players.some((p) => p.id === playerId)) return { state, errors: orders.map((order, index) => ({ index, order, error: 'Unknown player.' })) };
  const list = Array.isArray(orders) ? orders : [];
  const { accepted, errors } = project(s, playerId, list);
  s.orders[playerId] = accepted.filter((o) => o.type !== 'ready');
  if (accepted.some((o) => o.type === 'ready')) s.ready[playerId] = true;
  return { state: s, errors };
}

/** Resolution: economy orders for every player in initiative order, then market trades in initiative order. */
export function resolveEconomyOrders(s: WarState, ctx: RoundContext) {
  for (const group of [ECONOMY_ORDERS, MARKET_ORDERS]) {
    for (const pid of s.initiative) {
      for (const order of s.orders[pid] ?? []) {
        if (!group.has(order.type)) continue;
        const why = applyEconomyOrder(s, ctx, pid, order);
        if (why) ctx.event(pid, { kind: 'invalid', text: `Order skipped (${order.type}): ${why}` });
      }
    }
  }
}

