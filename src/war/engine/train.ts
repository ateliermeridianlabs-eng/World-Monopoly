// Training queues, batch sizes and Command (spec 8).
import { BUILDINGS, UNITS, UNIT_RULES, mapIndex } from '../data';
import type { BuildingType, Cost, UnitType, WarState } from '../types';
import { landmarkEffect } from './ages';
import type { RoundContext } from './context';
import { addUnit, canAfford, costText, pay, playerById } from './state';

/** Army size cap: base + per age + per barracks (capped) + landmark bonuses. */
export function command(s: WarState, playerId: string): number {
  const p = playerById(s, playerId);
  const c = UNIT_RULES.command;
  let barracks = 0;
  for (const ps of Object.values(s.provinces)) if (ps.owner === playerId) barracks += ps.buildings.filter((b) => b === 'barracks').length;
  return c.base + c.perAge * p.age + c.perBarracks * Math.min(barracks, c.maxBarracks) + landmarkEffect(s, p, 'command');
}

/** Command used by units on the map and units in training. */
export function commandUsed(s: WarState, playerId: string): number {
  let n = 0;
  for (const u of s.units) if (u.owner === playerId) n += UNITS[u.type].command;
  for (const j of s.queues.training) if (j.player === playerId) n += UNITS[j.unit].command * j.count;
  return n;
}

export function batchSize(s: WarState, playerId: string): number {
  const b = UNIT_RULES.batch;
  return playerById(s, playerId).age >= b.largeFromAge ? b.largeSize : b.size;
}

export function trainingRounds(s: WarState, playerId: string, unit: UnitType): number {
  const p = playerById(s, playerId);
  return Math.max(1, UNITS[unit].rounds + landmarkEffect(s, p, 'trainingTime'));
}

/** Cost of `count` units (Great Forge metal discount applied, rounded up per batch). */
export function unitCost(s: WarState, playerId: string, unit: UnitType, count: number): Cost {
  const p = playerById(s, playerId);
  const disc = landmarkEffect(s, p, 'unitMetalDiscount');
  const out: Cost = {};
  for (const [r, v] of Object.entries(UNITS[unit].cost) as [keyof Cost, number][]) {
    out[r] = r === 'metal' && disc ? Math.ceil(v * count * (1 - disc)) : v * count;
  }
  return out;
}

export interface TrainOrder {
  province: string;
  building: BuildingType;
  unit: UnitType;
  count: number;
  zone?: string;
}

/** Why this batch cannot start now, or null. */
export function trainCheck(s: WarState, playerId: string, o: TrainOrder): string | null {
  const p = playerById(s, playerId);
  const def = UNITS[o.unit];
  if (!def) return 'Unknown unit.';
  if (!def.builtAt.length) return `${def.name} cannot be trained.`;
  const ps = s.provinces[o.province];
  if (!ps || ps.owner !== playerId) return 'You do not own this province.';
  if (!ps.buildings.includes(o.building)) return `No ${BUILDINGS[o.building]?.name ?? o.building} here.`;
  if (!def.builtAt.includes(o.building) || !(BUILDINGS[o.building].trains ?? []).includes(o.unit)) return `${BUILDINGS[o.building].name} cannot train ${def.name}.`;
  if (p.age < def.age) return `${def.name} needs a later age.`;
  if (s.queues.training.some((j) => j.province === o.province && j.building === o.building)) return `This ${BUILDINGS[o.building].name} is already training a batch.`;
  const max = batchSize(s, playerId);
  if (!Number.isInteger(o.count) || o.count < 1 || o.count > max) return `A batch is 1 to ${max} units.`;
  if (def.command > 0 && commandUsed(s, playerId) + def.command * o.count > command(s, playerId)) {
    return `Not enough Command (${commandUsed(s, playerId)} of ${command(s, playerId)} used).`;
  }
  if (def.people && p.population - o.count < 1) return `Not enough people (${p.population} available, 1 must stay).`;
  if (def.domain === 'sea') {
    const coast = mapIndex(s.mapId).province.get(o.province)?.coast ?? [];
    if (!coast.length) return 'Ships need a coast.';
    if (o.zone && !coast.includes(o.zone)) return 'That sea zone does not touch this province.';
  }
  const cost = unitCost(s, playerId, o.unit, o.count);
  if (!canAfford(p.stock, cost)) return `Needs ${costText(cost)}.`;
  return null;
}

export function startTraining(s: WarState, playerId: string, o: TrainOrder) {
  const p = playerById(s, playerId);
  const def = UNITS[o.unit];
  pay(p.stock, unitCost(s, playerId, o.unit, o.count));
  if (def.people) p.population -= o.count;
  let zone = o.zone;
  if (def.domain === 'sea' && !zone) zone = mapIndex(s.mapId).province.get(o.province)!.coast[0];
  s.queues.training.push({
    id: s.nextId++, player: playerId, province: o.province, building: o.building, unit: o.unit, count: o.count,
    roundsLeft: trainingRounds(s, playerId, o.unit), ...(zone ? { zone } : {}),
  });
}

/** Upkeep: advance training; finished batches appear (they can move next round). */
export function progressTraining(s: WarState, ctx: RoundContext) {
  const keep = [];
  for (const j of s.queues.training) {
    const ps = s.provinces[j.province];
    const def = UNITS[j.unit];
    if (ps.owner !== j.player || !ps.buildings.includes(j.building)) {
      // Lost the building: people in training go home.
      if (def.people) playerById(s, j.player).population += j.count;
      ctx.event(j.player, { kind: 'info', text: `Training of ${def.name} stopped: the ${BUILDINGS[j.building].name} was lost.`, at: j.province });
      continue;
    }
    j.roundsLeft--;
    if (j.roundsLeft > 0) {
      keep.push(j);
      continue;
    }
    const at = def.domain === 'sea' ? j.zone! : j.province;
    for (let i = 0; i < j.count; i++) addUnit(s, j.unit, j.player, at, s.round + 1);
    ctx.event(j.player, { kind: 'trained', text: `${j.count} ${def.name}${j.count > 1 ? 's' : ''} ready.`, at });
  }
  s.queues.training = keep;
}
