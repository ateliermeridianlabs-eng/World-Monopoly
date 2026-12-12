// World market (spec 4.7) and deals between players.
import { ECONOMY, GOODS, UNITS, WAR, mapIndex } from '../data';
import type { Cost, Good, Offer, Resource, WarState } from '../types';
import { landmarkEffect } from './ages';
import type { RoundContext } from './context';
import { isAtWar } from './diplomacy';
import { canAfford, costText, gain, paceRound, pay, playerById } from './state';

const M = ECONOMY.market;
const BASE = M.basePrice as Record<Good, number>;

/** Blockade: every sea zone touching your coast holds enemy warships and none of yours. */
export function blockaded(s: WarState, playerId: string): boolean {
  const idx = mapIndex(s.mapId);
  const zones = new Set<string>();
  for (const [id, ps] of Object.entries(s.provinces)) if (ps.owner === playerId) for (const z of idx.province.get(id)?.coast ?? []) zones.add(z);
  if (!zones.size) return false;
  for (const z of zones) {
    const here = s.units.filter((u) => u.at === z && UNITS[u.type].domain === 'sea' && UNITS[u.type].attack > 0);
    const mine = here.some((u) => u.owner === playerId);
    const enemy = here.some((u) => u.owner !== playerId && isAtWar(s, playerId, u.owner));
    if (mine || !enemy) return false;
  }
  return true;
}

export function marketCheck(s: WarState, playerId: string): string | null {
  const has = Object.values(s.provinces).some((ps) => ps.owner === playerId && ps.buildings.includes(M.needsBuilding as 'market'));
  if (!has) return 'You need a market (Village age).';
  if (blockaded(s, playerId)) return 'Your coast is blockaded.';
  return null;
}

const clampPrice = (g: Good, v: number) => Math.min(BASE[g] * M.maxPrice, Math.max(BASE[g] * M.minPrice, v));

/** Gold paid (buy) or received (sell) for qty units at current prices, including price impact. */
export function quote(s: WarState, good: Good, qty: number, buy: boolean, playerId?: string): number {
  const p0 = s.prices[good];
  const avg = buy ? p0 * (1 + (M.impactPerUnit * qty) / 2) : p0 * Math.max(0.2, 1 - (M.impactPerUnit * qty) / 2);
  let spread = M.sellSpread;
  if (!buy && playerId) {
    const better = landmarkEffect(s, playerById(s, playerId), 'sellSpread');
    if (better) spread = Math.max(spread, better);
  }
  const total = buy ? avg * qty : avg * qty * spread;
  return buy ? Math.ceil(total) : Math.floor(total);
}

export function tradeCheck(s: WarState, playerId: string, good: Good, qty: number, buy: boolean): string | null {
  if (!GOODS.includes(good)) return 'That cannot be traded.';
  if (!Number.isInteger(qty) || qty < 1 || qty > M.maxPerOrder) return `Trade 1 to ${M.maxPerOrder} at a time.`;
  const why = marketCheck(s, playerId);
  if (why) return why;
  const p = playerById(s, playerId);
  if (buy) {
    const cost = quote(s, good, qty, true, playerId);
    if (p.stock.gold < cost) return `Needs ${cost} gold.`;
  } else if (p.stock[good] < qty) return `You have only ${Math.floor(p.stock[good])} ${ECONOMY.resourceNames[good]}.`;
  return null;
}

export function trade(s: WarState, playerId: string, good: Good, qty: number, buy: boolean): number {
  const p = playerById(s, playerId);
  const gold = quote(s, good, qty, buy, playerId);
  if (buy) {
    p.stock.gold -= gold;
    p.stock[good] += qty;
    s.prices[good] = clampPrice(good, s.prices[good] * (1 + M.impactPerUnit) ** qty);
  } else {
    p.stock[good] -= qty;
    p.stock.gold += gold;
    s.prices[good] = clampPrice(good, s.prices[good] * (1 - M.impactPerUnit) ** qty);
  }
  return gold;
}

/** Prices drift back toward base every round. */
export function driftPrices(s: WarState) {
  for (const g of GOODS) s.prices[g] = Math.round(clampPrice(g, s.prices[g] + (BASE[g] - s.prices[g]) * M.driftPerRound) * 1000) / 1000;
}

/** Market value of a bundle (gold counts 1). */
export function dealValue(s: WarState, c: Cost): number {
  let v = 0;
  for (const [r, n] of Object.entries(c) as [Resource, number][]) v += (r === 'gold' ? 1 : s.prices[r as Good]) * n;
  return v;
}

const cleanCost = (c: Cost) => (Object.entries(c ?? {}) as [Resource, number][]).every(([r, v]) => ECONOMY.resources.includes(r) && Number.isFinite(v) && v >= 0);

export function dealCheck(s: WarState, playerId: string, target: string, give: Cost, get: Cost): string | null {
  if (s.round < paceRound(s, ECONOMY.deals.openRound)) return `Deals open on round ${paceRound(s, ECONOMY.deals.openRound)}.`;
  if (target === playerId || !s.players.some((p) => p.id === target)) return 'Pick another player.';
  if (!cleanCost(give) || !cleanCost(get)) return 'Bad deal amounts.';
  if (dealValue(s, give) + dealValue(s, get) <= 0) return 'The deal is empty.';
  if (isAtWar(s, playerId, target)) return 'You are at war with them.';
  if (!canAfford(playerById(s, playerId).stock, give)) return `You do not have ${costText(give)}.`;
  return null;
}

/** Apply an accepted deal if both sides can still pay. Called by the war layer's resolveDiplomacy. */
export function settleDeal(s: WarState, ctx: RoundContext, offer: Offer): boolean {
  const a = playerById(s, offer.from);
  const b = playerById(s, offer.to);
  const give = offer.give ?? {};
  const get = offer.get ?? {};
  if (!canAfford(a.stock, give) || !canAfford(b.stock, get)) {
    ctx.event(a.id, { kind: 'deal', text: `Deal with ${b.name} failed: someone could not pay.` });
    ctx.event(b.id, { kind: 'deal', text: `Deal with ${a.name} failed: someone could not pay.` });
    return false;
  }
  pay(a.stock, give);
  gain(b.stock, give);
  pay(b.stock, get);
  gain(a.stock, get);
  ctx.event(a.id, { kind: 'deal', text: `Deal with ${b.name}: gave ${costText(give)}, got ${costText(get)}.` });
  ctx.event(b.id, { kind: 'deal', text: `Deal with ${a.name}: gave ${costText(get)}, got ${costText(give)}.` });
  if (offer.pact) {
    s.diplomacy.pacts.push({ a: a.id < b.id ? a.id : b.id, b: a.id < b.id ? b.id : a.id, until: s.round + WAR.diplomacy.pactRounds - 1 });
    ctx.news({ kind: 'pact', text: `${a.name} and ${b.name} signed a non-aggression pact.`, players: [a.id, b.id] });
  }
  return true;
}
