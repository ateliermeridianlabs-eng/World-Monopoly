// WAR LAYER (P3) STUB. Created by the core engine package; the war layer package owns and replaces this file.
// Spec section 12: stances, war declarations with one round of warning, peace, pacts, alliances, Traitor marks.
// Deals: the core engine validates offerDeal and settles accepted deals with settleDeal (market.ts);
// resolveDiplomacy must call settleDeal for an accepted deal offer.
import type { Alliance, Order, WarState } from '../types';
import type { RoundContext } from './context';
import { settleDeal } from './market';

export const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

export function isAtWar(s: WarState, a: string, b: string): boolean {
  return s.diplomacy.stances[pairKey(a, b)] === 'war';
}

export function allianceOf(s: WarState, playerId: string): Alliance | null {
  return s.diplomacy.alliances.find((al) => al.members.includes(playerId)) ?? null;
}

export function areAllied(s: WarState, a: string, b: string): boolean {
  const al = allianceOf(s, a);
  return !!al && al.members.includes(b);
}

/** Why this diplomacy order (declareWar, offerPeace, offerPact, offerAlliance, leaveAlliance, answer to a
 *  non-deal offer) is illegal, or null. STUB: allows everything except war before protection ends. */
export function validateDiplomacy(s: WarState, playerId: string, order: Order): string | null {
  void playerId;
  if (order.type === 'declareWar' && s.round < 20) return 'No wars before round 20.';
  return null;
}

/** Resolution step 1: apply answers, pending wars, pacts, alliances; expire offers. STUB: deals and offers only. */
export function resolveDiplomacy(s: WarState, ctx: RoundContext): void {
  for (const pid of s.initiative) {
    for (const o of s.orders[pid] ?? []) {
      if (o.type !== 'answer') continue;
      const offer = s.diplomacy.offers.find((x) => x.id === o.offer && x.to === pid);
      if (!offer) continue;
      s.diplomacy.offers = s.diplomacy.offers.filter((x) => x !== offer);
      if (o.accept && offer.kind === 'deal') settleDeal(s, ctx, offer);
    }
  }
  for (const pid of s.initiative) {
    for (const o of s.orders[pid] ?? []) {
      if (o.type === 'offerDeal') {
        s.diplomacy.offers.push({ id: s.nextId++, kind: 'deal', from: pid, to: o.target, round: s.round, give: o.give, get: o.get, pact: o.pact });
      }
    }
  }
  s.diplomacy.offers = s.diplomacy.offers.filter((x) => x.round >= s.round - 1);
}
