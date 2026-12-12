// War layer: diplomacy (spec 12). Stances, war declarations with one round of warning, peace, non-aggression
// pacts, alliances (capped), Traitor marks, protection before round 20.
// Deals: the core engine validates offerDeal (market.ts dealCheck) and settles accepted deals with settleDeal.
import { WAR } from '../data';
import type { Alliance, Marks, Offer, Order, PlayerState, WarState } from '../types';
import type { RoundContext } from './context';
import { settleDeal } from './market';
import { paceRound, playerById } from './state';

const D = WAR.diplomacy;

export const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

export function isAtWar(s: WarState, a: string, b: string): boolean {
  if (a === b) return false;
  return s.diplomacy.stances[pairKey(a, b)] === 'war';
}

/** At war now, or a declared war that takes effect at the start of this round's resolution (planning view). */
export function willBeAtWar(s: WarState, a: string, b: string): boolean {
  if (isAtWar(s, a, b)) return true;
  const k = pairKey(a, b);
  return s.diplomacy.pendingWars.some((w) => pairKey(w.from, w.to) === k && w.round < s.round);
}

export function allianceOf(s: WarState, playerId: string): Alliance | null {
  return s.diplomacy.alliances.find((al) => al.members.includes(playerId)) ?? null;
}

export function areAllied(s: WarState, a: string, b: string): boolean {
  if (a === b) return true;
  const al = allianceOf(s, a);
  return !!al && al.members.includes(b);
}

/** The players who share a win with this player right now (alliance at least allianceShareAge rounds old). */
export function winGroup(s: WarState, playerId: string): string[] {
  const al = allianceOf(s, playerId);
  if (al && s.round - al.since >= D.allianceShareAge) return [...al.members].sort();
  return [playerId];
}

export function hasPact(s: WarState, a: string, b: string): boolean {
  const k = pairKey(a, b);
  return s.diplomacy.pacts.some((p) => pairKey(p.a, p.b) === k && p.until >= s.round);
}

export function marksOf(s: WarState, playerId: string): Marks {
  return s.diplomacy.marks[playerId] ?? { traitorUntil: 0, noPactsUntil: 0 };
}

export const isTraitor = (s: WarState, playerId: string) => marksOf(s, playerId).traitorUntil >= s.round;
const pactsBlocked = (s: WarState, playerId: string) => marksOf(s, playerId).noPactsUntil >= s.round;

export const warOpensRound = (s: WarState) => paceRound(s, WAR.protection.noWarBefore);
export const capitalsOpenRound = (s: WarState) => paceRound(s, WAR.protection.capitalSafeBefore);

function pendingBetween(s: WarState, a: string, b: string): boolean {
  const k = pairKey(a, b);
  return s.diplomacy.pendingWars.some((w) => pairKey(w.from, w.to) === k);
}

function offerExists(s: WarState, kind: Offer['kind'], a: string, b: string): boolean {
  return s.diplomacy.offers.some((o) => o.kind === kind && o.from === a && o.to === b);
}

function allianceCheck(s: WarState, a: string, b: string): string | null {
  if (willBeAtWar(s, a, b)) return 'You are at war.';
  if (pactsBlocked(s, a) || pactsBlocked(s, b)) return 'A Traitor cannot sign alliances yet.';
  const pa = playerById(s, a), pb = playerById(s, b);
  if (pa.rebel || pb.rebel) return 'Rebels cannot sign alliances.';
  const aa = allianceOf(s, a), ab = allianceOf(s, b);
  if (aa && ab) return aa.id === ab.id ? 'You are already allies.' : 'Both of you are already in alliances.';
  const size = (aa?.members.length ?? 1) + (ab?.members.length ?? 1);
  if (size > D.allianceCap) return `Alliances have at most ${D.allianceCap} members.`;
  return null;
}

function pactCheck(s: WarState, a: string, b: string): string | null {
  if (willBeAtWar(s, a, b)) return 'You are at war: offer peace first.';
  if (hasPact(s, a, b)) return 'You already have a pact.';
  if (pactsBlocked(s, a) || pactsBlocked(s, b)) return 'A Traitor cannot sign pacts yet.';
  return null;
}

/** Why this diplomacy order is illegal, or null. Covers declareWar, offerPeace, offerPact, offerAlliance,
 *  leaveAlliance and answers to non-deal offers (deal answers are checked by the core engine first). */
export function validateDiplomacy(s: WarState, playerId: string, order: Order): string | null {
  const me = playerById(s, playerId);
  switch (order.type) {
    case 'declareWar': {
      const t = order.target;
      if (s.round < warOpensRound(s)) return `No wars before round ${warOpensRound(s)}.`;
      if (isAtWar(s, playerId, t)) return 'You are already at war.';
      if (pendingBetween(s, playerId, t)) return 'War is already declared.';
      const blocked = s.diplomacy.warBlockedUntil[pairKey(playerId, t)] ?? 0;
      if (s.round < blocked) return `You made peace recently: war is possible from round ${blocked}.`;
      return null;
    }
    case 'offerPeace':
      if (!willBeAtWar(s, playerId, order.target) && !pendingBetween(s, playerId, order.target)) return 'You are not at war.';
      if (offerExists(s, 'peace', playerId, order.target)) return 'Peace is already offered.';
      return null;
    case 'offerPact':
      if (offerExists(s, 'pact', playerId, order.target)) return 'A pact is already offered.';
      if (me.rebel) return 'Rebels cannot sign pacts.';
      return pactCheck(s, playerId, order.target);
    case 'offerAlliance':
      if (offerExists(s, 'alliance', playerId, order.target)) return 'An alliance is already offered.';
      return allianceCheck(s, playerId, order.target);
    case 'leaveAlliance': {
      const al = allianceOf(s, playerId);
      if (!al) return 'You are not in an alliance.';
      if (al.leaving.includes(playerId)) return 'You are already leaving.';
      return null;
    }
    case 'answer': {
      const offer = s.diplomacy.offers.find((x) => x.id === order.offer);
      if (!offer || offer.to !== playerId) return 'No such offer.';
      if (!order.accept) return null;
      if (offer.kind === 'peace') return willBeAtWar(s, offer.from, playerId) || pendingBetween(s, offer.from, playerId) ? null : 'You are not at war.';
      if (offer.kind === 'pact') return pactCheck(s, offer.from, playerId);
      if (offer.kind === 'alliance') return allianceCheck(s, offer.from, playerId);
      if (offer.kind === 'deal' && offer.pact) return hasPact(s, offer.from, playerId) ? null : pactCheck(s, offer.from, playerId);
      return null;
    }
    default:
      return null;
  }
}

// ---------- state changes ----------

function name(s: WarState, id: string) {
  return s.players.find((p) => p.id === id)?.name ?? id;
}

/** Mark a betrayal: Traitor for traitorRounds (defense penalty), no pacts or alliances for noPactRounds. */
export function markTraitor(s: WarState, ctx: RoundContext, playerId: string, why: string) {
  s.diplomacy.marks[playerId] = { traitorUntil: s.round + D.traitorRounds - 1, noPactsUntil: s.round + D.noPactRounds - 1 };
  ctx.news({ kind: 'betrayal', text: `${name(s, playerId)} is a Traitor: ${why}`, players: [playerId] });
}

export function setWar(s: WarState, a: string, b: string) {
  s.diplomacy.stances[pairKey(a, b)] = 'war';
}

function makePeace(s: WarState, a: string, b: string) {
  const k = pairKey(a, b);
  delete s.diplomacy.stances[k];
  s.diplomacy.pendingWars = s.diplomacy.pendingWars.filter((w) => pairKey(w.from, w.to) !== k);
  s.diplomacy.warBlockedUntil[k] = s.round + D.peaceCooldown;
}

function addPact(s: WarState, a: string, b: string) {
  const k = pairKey(a, b);
  s.diplomacy.pacts = s.diplomacy.pacts.filter((p) => pairKey(p.a, p.b) !== k);
  const [x, y] = a < b ? [a, b] : [b, a];
  s.diplomacy.pacts.push({ a: x, b: y, until: s.round + D.pactRounds - 1 });
}

function removeFromAlliance(s: WarState, playerId: string) {
  const al = allianceOf(s, playerId);
  if (!al) return;
  al.members = al.members.filter((m) => m !== playerId);
  al.leaving = al.leaving.filter((m) => m !== playerId);
  if (al.members.length < 2) s.diplomacy.alliances = s.diplomacy.alliances.filter((x) => x !== al);
}

function joinAlliance(s: WarState, a: string, b: string) {
  const aa = allianceOf(s, a), ab = allianceOf(s, b);
  if (aa && !ab) aa.members.push(b);
  else if (ab && !aa) ab.members.push(a);
  else if (!aa && !ab) s.diplomacy.alliances.push({ id: s.nextId++, members: [a, b], since: s.round, leaving: [] });
  // Allies are never at war with each other.
  const al = allianceOf(s, a)!;
  for (const m of al.members) for (const n of al.members) if (m < n) {
    delete s.diplomacy.stances[pairKey(m, n)];
  }
  // A new member restarts the clock for a shared win (no buying into a nearly-won alliance).
  if (aa || ab) al.since = s.round;
}

/** A war takes effect: breaking a pact or attacking an ally is a betrayal. */
function startWar(s: WarState, ctx: RoundContext, from: string, to: string) {
  const k = pairKey(from, to);
  let betrayal: string | null = null;
  if (hasPact(s, from, to)) {
    s.diplomacy.pacts = s.diplomacy.pacts.filter((p) => pairKey(p.a, p.b) !== k);
    betrayal = `broke the pact with ${name(s, to)}.`;
  }
  if (areAllied(s, from, to)) {
    removeFromAlliance(s, from);
    betrayal = `turned on an ally, ${name(s, to)}.`;
  }
  setWar(s, from, to);
  ctx.news({ kind: 'war', text: `${name(s, from)} is now at war with ${name(s, to)}.`, players: [from, to] });
  ctx.event(to, { kind: 'diplomacy', text: `${name(s, from)} is at war with you.` });
  if (betrayal) markTraitor(s, ctx, from, betrayal);
}

function applyAnswer(s: WarState, ctx: RoundContext, offer: Offer, accept: boolean) {
  const from = offer.from, to = offer.to;
  if (!accept) {
    ctx.event(from, { kind: 'diplomacy', text: `${name(s, to)} declined your ${offer.kind} offer.` });
    return;
  }
  switch (offer.kind) {
    case 'deal':
      // settleDeal (core engine) also signs the attached pact, if any.
      settleDeal(s, ctx, offer);
      return;
    case 'peace':
      makePeace(s, from, to);
      ctx.news({ kind: 'peace', text: `${name(s, from)} and ${name(s, to)} made peace.`, players: [from, to] });
      return;
    case 'pact':
      addPact(s, from, to);
      ctx.news({ kind: 'pact', text: `${name(s, from)} and ${name(s, to)} signed a non-aggression pact (${D.pactRounds} rounds).`, players: [from, to] });
      return;
    case 'alliance':
      joinAlliance(s, from, to);
      ctx.news({ kind: 'alliance', text: `${name(s, from)} and ${name(s, to)} are now allies.`, players: allianceOf(s, from)?.members ?? [from, to] });
      return;
  }
}

/**
 * Resolution step 1 (spec 2): declared wars take effect, alliance leaves take effect, answers apply (initiative
 * order), then this round's new declarations and offers are recorded (they become answerable next round).
 */
export function resolveDiplomacy(s: WarState, ctx: RoundContext): void {
  const dip = s.diplomacy;
  // 1. Wars declared last round (or earlier) take effect.
  const due = dip.pendingWars.filter((w) => w.round < s.round);
  dip.pendingWars = dip.pendingWars.filter((w) => w.round >= s.round);
  for (const w of due) if (!isAtWar(s, w.from, w.to)) startWar(s, ctx, w.from, w.to);
  // 2. Leaving members go.
  for (const al of [...dip.alliances]) {
    for (const m of [...al.leaving]) {
      removeFromAlliance(s, m);
      ctx.news({ kind: 'alliance', text: `${name(s, m)} left the alliance.`, players: [m] });
    }
  }
  // 3. Answers.
  for (const pid of s.initiative) {
    for (const o of s.orders[pid] ?? []) {
      if (o.type !== 'answer') continue;
      const offer = dip.offers.find((x) => x.id === o.offer && x.to === pid);
      if (!offer) continue;
      const why = o.accept && offer.kind !== 'deal' ? validateDiplomacy(s, pid, o) : null;
      dip.offers = dip.offers.filter((x) => x !== offer);
      if (o.accept && offer.kind !== 'deal') {
        if (why) {
          ctx.event(pid, { kind: 'invalid', text: `Could not accept: ${why}` });
          ctx.event(offer.from, { kind: 'diplomacy', text: `Your ${offer.kind} offer to ${name(s, pid)} fell through: ${why}` });
          continue;
        }
      }
      applyAnswer(s, ctx, offer, o.accept);
    }
  }
  // 4. New declarations and offers.
  for (const pid of s.initiative) {
    for (const o of s.orders[pid] ?? []) {
      switch (o.type) {
        case 'declareWar': {
          const why = validateDiplomacy(s, pid, o);
          if (why) { ctx.event(pid, { kind: 'invalid', text: `War not declared: ${why}` }); break; }
          dip.pendingWars.push({ from: pid, to: o.target, round: s.round });
          ctx.news({ kind: 'war', text: `${name(s, pid)} declared war on ${name(s, o.target)}. It takes effect next round.`, players: [pid, o.target] });
          break;
        }
        case 'offerPeace':
        case 'offerPact':
        case 'offerAlliance': {
          const why = validateDiplomacy(s, pid, o);
          if (why) { ctx.event(pid, { kind: 'invalid', text: `Offer not sent: ${why}` }); break; }
          const kind = o.type === 'offerPeace' ? 'peace' : o.type === 'offerPact' ? 'pact' : 'alliance';
          dip.offers.push({ id: s.nextId++, kind, from: pid, to: o.target, round: s.round });
          ctx.event(o.target, { kind: 'diplomacy', text: `${name(s, pid)} offers ${kind === 'pact' ? 'a non-aggression pact' : kind === 'alliance' ? 'an alliance' : 'peace'}.` });
          break;
        }
        case 'offerDeal':
          dip.offers.push({ id: s.nextId++, kind: 'deal', from: pid, to: o.target, round: s.round, give: o.give, get: o.get, pact: o.pact });
          ctx.event(o.target, { kind: 'deal', text: `${name(s, pid)} offers a deal.` });
          break;
        case 'leaveAlliance': {
          const al = allianceOf(s, pid);
          if (al && !al.leaving.includes(pid)) al.leaving.push(pid);
          break;
        }
        default:
          break;
      }
    }
  }
  // 5. Expiry.
  dip.offers = dip.offers.filter((x) => x.round > s.round - D.offerExpireRounds);
  dip.pacts = dip.pacts.filter((p) => p.until >= s.round);
  for (const [id, m] of Object.entries(dip.marks)) if (m.traitorUntil < s.round && m.noPactsUntil < s.round) delete dip.marks[id];
}

/** Rebels are always at war with the player who took their last province. */
export function rebelWar(s: WarState, p: PlayerState) {
  if (!p.rebelTarget) return;
  removeFromAlliance(s, p.id);
  setWar(s, p.id, p.rebelTarget);
}
