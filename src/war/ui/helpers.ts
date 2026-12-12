// Shared lookups and text for the war UI.
import { AGES, BUILDINGS, ECONOMY, RESOURCE_NAMES, RESOURCES, UNITS, mapIndex } from '../data';
import { NEUTRAL } from '../types';
import type { Cost, Order, PlayerView, PublicPlayer, Resource, Stock } from '../types';
import { resIcon } from './art';
import { esc } from './dom';
import { NEUTRAL_COLOR, realmLook } from './realms';
import type { RealmLook } from './realms';

export function placeName(mapId: string, id: string): string {
  const idx = mapIndex(mapId);
  return idx.province.get(id)?.name ?? idx.sea.get(id)?.name ?? id;
}

export function lookOf(v: PlayerView | { mapId: string; players: PublicPlayer[] }, playerId: string | undefined): RealmLook {
  const p = v.players.find((x) => x.id === playerId);
  if (!p) return { id: NEUTRAL, name: 'Wild land', color: NEUTRAL_COLOR, emblem: '·' };
  const ring = mapIndex(v.mapId).map.homelands.indexOf(p.realm);
  return realmLook(p.realm, ring < 0 ? p.seat : ring);
}

export function playerName(v: PlayerView, id: string | undefined): string {
  if (!id || id === NEUTRAL) return 'Wild land';
  return v.players.find((p) => p.id === id)?.name ?? id;
}

/** Colored emblem chip: realm color plus emblem letter (identity never depends on color alone). */
export function chip(v: PlayerView, id: string, withName = true): string {
  const l = lookOf(v, id);
  const p = v.players.find((x) => x.id === id);
  return `<span class="chip" style="--c:${l.color}"><b>${esc(l.emblem)}</b>${withName ? esc(p?.name ?? l.name) : ''}</span>`;
}

export const ageName = (age: number) => AGES[age - 1]?.name ?? `Age ${age}`;
export const ageTitle = (age: number) => `${AGES[age - 1]?.name ?? ''} (${AGES[age - 1]?.era ?? ''} Age)`;

/** Cost as icons; parts the stock cannot cover are red. */
export function costHtml(cost: Cost, stock?: Stock): string {
  const parts = (Object.entries(cost) as [Resource, number][]).filter(([, n]) => n > 0);
  if (!parts.length) return '<span class="muted">free</span>';
  return parts
    .map(([r, n]) => `<span class="cost${stock && (stock[r] ?? 0) < n ? ' short' : ''}" title="${esc(RESOURCE_NAMES[r])}">${resIcon(r, RESOURCE_NAMES[r])}${n}</span>`)
    .join(' ');
}

export const resName = (r: Resource) => RESOURCE_NAMES[r];
export const unlockedResources = (age: number) => RESOURCES.filter((r) => (ECONOMY.resourceAge as Record<string, number>)[r] <= age);

/** One line of plain language for a queued order. */
export function describeOrder(v: PlayerView, o: Order): string {
  const P = (id: string) => placeName(v.mapId, id);
  switch (o.type) {
    case 'setLabor': {
      const parts = (Object.entries(o.labor) as [Resource, number][]).filter(([, n]) => n > 0).map(([r, n]) => `${n} ${RESOURCE_NAMES[r].toLowerCase()}`);
      return `Workers: ${parts.join(', ') || 'none assigned'}`;
    }
    case 'setGrowth':
      return o.on ? 'Let the population grow' : 'Stop population growth';
    case 'build':
      return `Build ${BUILDINGS[o.building].name} in ${P(o.province)}`;
    case 'cancelBuild':
      return `Cancel construction #${o.job} (50 percent refund)`;
    case 'train':
      return `Train ${o.count} ${UNITS[o.unit].name}${o.count > 1 ? 's' : ''} in ${P(o.province)}`;
    case 'research':
      return `Research ${ECONOMY.research.tracks[o.track].name}`;
    case 'startAge': {
      const next = AGES[v.self.age];
      return `Start the ${next?.name ?? 'next'} age: build the ${next?.landmarks?.[o.landmark].name ?? 'landmark'}`;
    }
    case 'buy':
      return `Buy ${o.qty} ${RESOURCE_NAMES[o.good].toLowerCase()}`;
    case 'sell':
      return `Sell ${o.qty} ${RESOURCE_NAMES[o.good].toLowerCase()}`;
    case 'move': {
      const us = v.units.filter((u) => o.units.includes(u.id));
      const from = us[0] ? P(us[0].at) : '?';
      return `Move ${us.length} unit${us.length === 1 ? '' : 's'} from ${from} to ${P(o.to)}`;
    }
    case 'declareWar':
      return `Declare war on ${playerName(v, o.target)} (starts next round)`;
    case 'offerPeace':
      return `Offer peace to ${playerName(v, o.target)}`;
    case 'offerPact':
      return `Offer a non-aggression pact to ${playerName(v, o.target)}`;
    case 'offerAlliance':
      return `Offer an alliance to ${playerName(v, o.target)}`;
    case 'leaveAlliance':
      return 'Leave your alliance';
    case 'offerDeal':
      return `Offer ${playerName(v, o.target)} a deal: give ${costText(o.give)}, get ${costText(o.get)}${o.pact ? ', with a pact' : ''}`;
    case 'answer': {
      const off = v.diplomacy.offers.find((x) => x.id === o.offer);
      return `${o.accept ? 'Accept' : 'Decline'} ${off ? `${playerName(v, off.from)}'s ${off.kind} offer` : 'an offer'}`;
    }
    case 'setCapital':
      return `Move the court to ${P(o.province)}`;
    case 'ready':
      return 'Ready';
    default:
      return 'Order';
  }
}

export function costText(c: Cost): string {
  const parts = (Object.entries(c) as [Resource, number][]).filter(([, n]) => n > 0).map(([r, n]) => `${n} ${RESOURCE_NAMES[r].toLowerCase()}`);
  return parts.join(', ') || 'nothing';
}

/** Merge a new order into a list: one labor plan, one growth setting, one move per unit, one answer per offer, one age-up. */
export function mergeOrder(list: Order[], o: Order): Order[] {
  let out = list.filter((x) => x.type !== 'ready');
  if (o.type === 'setLabor' || o.type === 'setGrowth' || o.type === 'startAge' || o.type === 'leaveAlliance' || o.type === 'setCapital') {
    out = out.filter((x) => x.type !== o.type);
  }
  if (o.type === 'move') out = out.filter((x) => x.type !== 'move' || !x.units.some((u) => o.units.includes(u)));
  if (o.type === 'answer') out = out.filter((x) => x.type !== 'answer' || x.offer !== o.offer);
  if (o.type === 'declareWar' || o.type === 'offerPeace' || o.type === 'offerPact' || o.type === 'offerAlliance') {
    out = out.filter((x) => !(x.type === o.type && x.target === o.target));
  }
  return [...out, o];
}
