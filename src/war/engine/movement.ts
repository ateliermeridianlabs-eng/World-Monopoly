// War layer: movement (spec 10). Land moves (two steps for move-2 units when the first step is friendly or empty
// wild land), sea moves zone to zone, landings across one sea zone you control, air strikes and rebases.
// Entering a province owned by a player you are at war with, a tribe, or a place holding their units is an attack.
// Claiming wild land is NOT done here: the core engine's claim step runs right after movement.
import { BUILDINGS, UNITS, hopDistance, mapIndex } from '../data';
import { NEUTRAL } from '../types';
import type { Domain, Order, Unit, WarState } from '../types';
import { landmarkEffect } from './ages';
import type { RoundContext } from './context';
import { fightBattle } from './combat';
import { areAllied, capitalsOpenRound, isAtWar, willBeAtWar } from './diplomacy';
import { playerById } from './state';

type MoveOrder = Extract<Order, { type: 'move' }>;
type Hostility = (s: WarState, a: string, b: string) => boolean;

export type MoveKind = 'land' | 'sea' | 'landing' | 'strike' | 'rebase';
export interface MovePlan {
  kind: MoveKind;
  units: Unit[];
  from: string;
  /** Places entered in order (the last one is the destination). */
  steps: string[];
  /** Sea zone crossed by a landing. */
  zone?: string;
}

const ships = (s: WarState, pid: string, zone: string) => s.units.filter((u) => u.at === zone && u.owner === pid && UNITS[u.type].domain === 'sea');

/** Boat space of the player's ships in a zone. */
export function boatSpace(s: WarState, pid: string, zone: string): number {
  return ships(s, pid, zone).reduce((n, u) => n + (UNITS[u.type].carries ?? 0), 0);
}

/** Hostile things in a place for this player: a tribe, an enemy owner, enemy units (per the war test). */
function hostility(s: WarState, pid: string, at: string, war: Hostility) {
  const owner = s.provinces[at]?.owner ?? NEUTRAL;
  const tribe = !!s.tribes[at];
  const enemyOwner = owner !== NEUTRAL && owner !== pid && war(s, pid, owner);
  const peaceOwner = owner !== NEUTRAL && owner !== pid && !enemyOwner && !areAllied(s, pid, owner);
  const enemyUnits = s.units.some((u) => u.at === at && u.owner !== pid && war(s, pid, u.owner));
  return { owner, tribe, enemyOwner, peaceOwner, enemyUnits, hostile: tribe || enemyOwner || enemyUnits };
}

/** Can units pass through (or stop in) this place without a fight? */
function passable(s: WarState, pid: string, at: string, war: Hostility): boolean {
  const h = hostility(s, pid, at, war);
  return !h.hostile && !h.peaceOwner;
}

function capitalOf(s: WarState, at: string): string | null {
  const q = s.players.find((p) => p.capital === at && s.provinces[at]?.owner === p.id);
  return q ? q.id : null;
}

/** Rules for entering the final place. Returns an error or null. */
function entryCheck(s: WarState, pid: string, units: Unit[], to: string, war: Hostility): string | null {
  const h = hostility(s, pid, to, war);
  if (h.peaceOwner) return `You are not at war with ${playerById(s, h.owner).name}.`;
  if (!h.hostile) return null;
  if (units.some((u) => UNITS[u.type].noAttack)) return 'Scouts cannot attack: move them on their own.';
  const cap = capitalOf(s, to);
  if (cap && cap !== pid && s.round < capitalsOpenRound(s)) return `Capitals cannot be attacked before round ${capitalsOpenRound(s)}.`;
  return null;
}

function airRange(s: WarState, pid: string, u: Unit): number {
  const def = UNITS[u.type];
  let r = (def.range ?? 0) + landmarkEffect(s, playerById(s, pid), 'airRange');
  const carrierHere = s.units.some((c) => c.at === u.at && c.owner === pid && UNITS[c.type].airRange);
  if (carrierHere) r += Math.max(...s.units.filter((c) => c.at === u.at && c.owner === pid).map((c) => UNITS[c.type].airRange ?? 0));
  return r;
}

/** Can aircraft be based here (own airbase province, or a zone with an own carrier)? */
function airBase(s: WarState, pid: string, at: string): boolean {
  const ps = s.provinces[at];
  if (ps) return ps.owner === pid && ps.buildings.some((b) => b === 'airbase' || (BUILDINGS[b].trains ?? []).includes('fighter'));
  return s.units.some((u) => u.at === at && u.owner === pid && UNITS[u.type].airRange);
}

/** Work out what a move order does, or why it is illegal. `war` decides who counts as an enemy. */
export function planMove(s: WarState, pid: string, order: MoveOrder, war: Hostility = willBeAtWar): MovePlan | string {
  if (!Array.isArray(order.units) || !order.units.length) return 'Pick at least one unit.';
  const idx = mapIndex(s.mapId);
  const p = s.players.find((x) => x.id === pid);
  if (!p) return 'Unknown player.';
  const units: Unit[] = [];
  for (const id of order.units) {
    const u = s.units.find((x) => x.id === id);
    if (!u || u.owner !== pid) return 'That unit is not yours.';
    if (u.readyRound > s.round) return 'New units cannot move on the round they appear.';
    if (p.unpaidRounds > 0 && Object.keys(UNITS[u.type].upkeep).length) return 'Unpaid units cannot move until upkeep is paid.';
    if (units.some((x) => x.id === u.id)) return 'A unit is listed twice.';
    units.push(u);
  }
  const from = units[0].at;
  if (units.some((u) => u.at !== from)) return 'All units in a move must start in the same place.';
  const domains = new Set<Domain>(units.map((u) => UNITS[u.type].domain));
  if (domains.size > 1) return 'Land, sea and air units move separately.';
  const domain = [...domains][0];
  const to = order.to;
  if (to === from) return 'Pick another place.';
  const isProvince = idx.province.has(to);
  const isZone = idx.sea.has(to);
  if (!isProvince && !isZone) return 'Unknown destination.';
  const minMove = Math.min(...units.map((u) => UNITS[u.type].move ?? 1));

  if (domain === 'air') {
    for (const u of units) if (hopDistance(s.mapId, from, to) > airRange(s, pid, u)) return 'Out of range.';
    const h = hostility(s, pid, to, war);
    if (h.enemyUnits) {
      const cap = capitalOf(s, to);
      if (cap && cap !== pid && s.round < capitalsOpenRound(s)) return `Capitals cannot be attacked before round ${capitalsOpenRound(s)}.`;
      return { kind: 'strike', units, from, steps: [to] };
    }
    if (airBase(s, pid, to)) return { kind: 'rebase', units, from, steps: [to] };
    return 'Aircraft can strike enemy units or rebase to your airbase or carrier.';
  }

  if (domain === 'sea') {
    if (!isZone) return 'Ships stay at sea.';
    const links = idx.sea.get(from)?.links ?? [];
    let steps: string[] | null = null;
    if (links.includes(to)) steps = [to];
    else if (minMove >= 2) {
      const mids = (order.path?.length === 2 ? [order.path[0]] : links.filter((m) => idx.sea.get(m)?.links.includes(to))).sort();
      const mid = mids.find((m) => links.includes(m) && idx.sea.get(m)?.links.includes(to) && passable(s, pid, m, war));
      if (mid) steps = [mid, to];
      else if (mids.length) return 'The way is blocked by enemy ships.';
    }
    if (!steps) return 'Too far for these ships.';
    const why = entryCheck(s, pid, units, to, war);
    return why ?? { kind: 'sea', units, from, steps };
  }

  // Land.
  if (!isProvince) return 'Land units cannot enter the sea.';
  const fromDef = idx.province.get(from);
  if (!fromDef) return 'Land units must start on land.';
  const links = fromDef.links;
  if (links.includes(to)) {
    const why = entryCheck(s, pid, units, to, war);
    return why ?? { kind: 'land', units, from, steps: [to] };
  }
  if (minMove >= 2) {
    const mids = (order.path?.length === 2 ? [order.path[0]] : links.filter((m) => idx.province.get(m)?.links.includes(to))).sort();
    const valid = mids.filter((m) => links.includes(m) && idx.province.get(m)?.links.includes(to));
    const mid = valid.find((m) => passable(s, pid, m, war));
    if (mid) {
      const why = entryCheck(s, pid, units, to, war);
      return why ?? { kind: 'land', units, from, steps: [mid, to] };
    }
    if (valid.length) return 'The first step must be through friendly or empty wild land.';
  }
  // Landing across one sea zone.
  const toDef = idx.province.get(to)!;
  const zones = fromDef.coast.filter((z) => toDef.coast.includes(z)).sort();
  if (zones.length) {
    const zone = order.path?.length === 2 && zones.includes(order.path[0]) ? order.path[0] : zones.find((z) => boatSpace(s, pid, z) >= units.length) ?? zones[0];
    if (!ships(s, pid, zone).length) return 'You need ships in the sea zone to land there.';
    if (s.units.some((u) => u.at === zone && u.owner !== pid && war(s, pid, u.owner) && UNITS[u.type].domain === 'sea')) return 'Enemy ships control that sea zone.';
    if (boatSpace(s, pid, zone) < units.length) return `Not enough boat space (${boatSpace(s, pid, zone)}).`;
    const why = entryCheck(s, pid, units, to, war);
    return why ?? { kind: 'landing', units, from, steps: [to], zone };
  }
  return 'Too far: pick a bordering province.';
}

/** Why this move order is illegal right now, or null (planning: declared wars count as wars). */
export function validateMove(s: WarState, playerId: string, order: MoveOrder): string | null {
  const plan = planMove(s, playerId, order, willBeAtWar);
  return typeof plan === 'string' ? plan : null;
}

/** Every place the given units could move to or attack this round (for highlighting). */
export function legalDestinations(s: WarState, playerId: string, unitIds: number[]): string[] {
  const idx = mapIndex(s.mapId);
  const first = s.units.find((u) => u.id === unitIds[0]);
  if (!first) return [];
  const cand = new Set<string>();
  const dist = new Map<string, number>([[first.at, 0]]);
  const queue = [first.at];
  const maxHops = UNITS[first.type].domain === 'air' ? 12 : 2;
  while (queue.length) {
    const cur = queue.shift()!;
    const d = dist.get(cur)!;
    if (d >= maxHops) continue;
    for (const n of idx.all.get(cur) ?? []) if (!dist.has(n)) { dist.set(n, d + 1); queue.push(n); }
  }
  for (const id of dist.keys()) if (id !== first.at) cand.add(id);
  return [...cand].sort().filter((to) => validateMove(s, playerId, { type: 'move', units: unitIds, to }) === null);
}

/** Resolve every player's move orders in initiative order (battles included). */
export function resolveMovement(s: WarState, ctx: RoundContext): void {
  const idx = mapIndex(s.mapId);
  const moved = new Set<number>();
  const boatsUsed = new Map<string, number>();
  for (const pid of s.initiative) {
    for (const o of s.orders[pid] ?? []) {
      if (o.type !== 'move') continue;
      // Units lost earlier this round drop out of the order.
      const alive = o.units.filter((id) => s.units.some((u) => u.id === id) && !moved.has(id));
      if (!alive.length) continue;
      const plan = planMove(s, pid, { ...o, units: alive }, isAtWar);
      if (typeof plan === 'string') {
        ctx.event(pid, { kind: 'invalid', text: `Move to ${idx.province.get(o.to)?.name ?? idx.sea.get(o.to)?.name ?? o.to} skipped: ${plan}` });
        continue;
      }
      for (const u of plan.units) moved.add(u.id);
      if (plan.kind === 'landing') {
        const key = `${pid}@${plan.zone}`;
        const used = boatsUsed.get(key) ?? 0;
        if (boatSpace(s, pid, plan.zone!) - used < plan.units.length) {
          ctx.event(pid, { kind: 'invalid', text: 'Landing skipped: the boats are already full this round.' });
          continue;
        }
        boatsUsed.set(key, used + plan.units.length);
      }
      executePlan(s, ctx, pid, plan);
    }
  }
}

function executePlan(s: WarState, ctx: RoundContext, pid: string, plan: MovePlan) {
  const idx = mapIndex(s.mapId);
  let here = plan.from;
  for (let i = 0; i < plan.steps.length; i++) {
    const step = plan.steps[i];
    const last = i === plan.steps.length - 1;
    const h = hostility(s, pid, step, isAtWar);
    if (!last) {
      if (!passable(s, pid, step, isAtWar)) {
        ctx.event(pid, { kind: 'info', text: `Move stopped: ${idx.province.get(step)?.name ?? step} is no longer safe to cross.`, at: here });
        return;
      }
      for (const u of plan.units) u.at = step;
      here = step;
      continue;
    }
    if (plan.kind === 'rebase') {
      for (const u of plan.units) u.at = step;
      return;
    }
    if (h.hostile) {
      fightBattle(s, ctx, {
        attacker: pid,
        units: plan.units.filter((u) => s.units.includes(u)),
        at: step,
        from: here,
        ...(plan.kind === 'landing' ? { landingZone: plan.zone } : {}),
        ...(plan.kind === 'strike' ? { strike: true } : {}),
      });
      return;
    }
    if (plan.kind === 'strike') return; // targets left before the strike
    for (const u of plan.units) u.at = step;
  }
}
