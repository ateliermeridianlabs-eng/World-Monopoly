// Work slots and labor focus (spec 4.2, 4.3). Workers are a number; the game puts them in the best slots.
import { BUILDINGS, ECONOMY, RESOURCES, RESOURCE_AGE, mapIndex } from '../data';
import type { Cost, PlayerState, Resource, Terrain, WarState } from '../types';
import { landmarkCostEffect, landmarkEffect } from './ages';
import { ownedProvinces, playerById } from './state';
import { edgeTerrainBonus } from './realm';

const YIELDS = ECONOMY.yields as Record<Terrain, Cost>;
const VARIANTS = ECONOMY.variants as Record<string, { bonus: Cost }>;
/** Value of each resource for placing spare workers (market base prices; gold 1). */
const VALUE: Record<Resource, number> = { ...(ECONOMY.market.basePrice as Record<Resource, number>), gold: 1 };

/** Total work slots in a province for its owner. */
export function slotsIn(s: WarState, provinceId: string): number {
  const def = mapIndex(s.mapId).province.get(provinceId);
  if (!def) return 0;
  const ps = s.provinces[provinceId];
  let n = def.slots ?? (def.capital ? ECONOMY.slots.capital : ECONOMY.slots.base);
  for (const b of ps.buildings) n += BUILDINGS[b].slots ?? 0;
  const owner = s.players.find((p) => p.id === ps.owner);
  if (owner) n += landmarkEffect(s, owner, 'slots');
  return n;
}

/** What one worker on `res` produces per round in this province for this player (before season and difficulty). */
export function yieldPer(s: WarState, p: PlayerState, provinceId: string, res: Resource): number {
  if (p.age < RESOURCE_AGE[res]) return 0;
  const def = mapIndex(s.mapId).province.get(provinceId);
  if (!def) return 0;
  // A realm edge can add output on a terrain, even a resource the terrain does not give by itself.
  const base = (YIELDS[def.terrain]?.[res] ?? 0) + edgeTerrainBonus(p, def.terrain, res);
  if (base <= 0) return 0;
  let y = base;
  if (def.region === 'gate') y += (ECONOMY.gateBonus as Cost)[res] ?? 0;
  const ps = s.provinces[provinceId];
  if (ps.variant) y += VARIANTS[ps.variant]?.bonus[res] ?? 0;
  if (ps.buildings.some((b) => BUILDINGS[b].improvement === res)) y += ECONOMY.improvementBonus;
  if (res !== 'gold') y += ECONOMY.toolsBonus[p.tech.tools] ?? 0;
  y += landmarkCostEffect(s, p, 'workerBonus')[res] ?? 0;
  return y;
}

export interface LaborAllocation {
  /** Workers per province and resource with the per-worker yield. */
  slots: { province: string; resource: Resource; workers: number; perWorker: number }[];
  /** Workers placed per resource (target ones and spare ones). */
  placed: Record<Resource, number>;
  /** Workers in the labor target that found no slot, per resource (shown in red). */
  noSlot: Record<Resource, number>;
  /** Workers not in the labor target that were put in the best free slot. */
  spare: number;
  /** Workers with nothing to do at all. */
  idle: number;
  /** Raw output per round (before season, difficulty and capital-loss modifiers). */
  output: Record<Resource, number>;
}

const zero = (): Record<Resource, number> => ({ food: 0, wood: 0, stone: 0, metal: 0, gold: 0, oil: 0, rare: 0 });

/**
 * Fill slots: for each resource in turn (labor target), best yield first, ties by province id.
 * Workers left over after the target (or when the target asks for fewer than the population) go to the
 * most valuable free slot, so new people never sit idle by default.
 */
export function allocateLabor(s: WarState, playerId: string, laborOverride?: Partial<Record<Resource, number>>): LaborAllocation {
  const p = playerById(s, playerId);
  const owned = ownedProvinces(s, playerId).sort();
  const free = new Map(owned.map((id) => [id, slotsIn(s, id)]));
  const out: LaborAllocation = { slots: [], placed: zero(), noSlot: zero(), spare: 0, idle: 0, output: zero() };
  let workers = Math.max(0, Math.floor(p.population));
  const labor = { ...p.labor, ...(laborOverride ?? {}) };
  const place = (province: string, res: Resource, n: number, perWorker: number) => {
    const existing = out.slots.find((x) => x.province === province && x.resource === res);
    if (existing) existing.workers += n;
    else out.slots.push({ province, resource: res, workers: n, perWorker });
    free.set(province, free.get(province)! - n);
    out.placed[res] += n;
    out.output[res] += n * perWorker;
    workers -= n;
  };
  for (const res of RESOURCES) {
    let want = Math.min(Math.max(0, Math.floor(labor[res] ?? 0)), workers);
    if (want <= 0) continue;
    const options = owned
      .map((id) => ({ id, y: yieldPer(s, p, id, res) }))
      .filter((o) => o.y > 0)
      .sort((a, b) => b.y - a.y || (a.id < b.id ? -1 : 1));
    for (const o of options) {
      if (want <= 0) break;
      const n = Math.min(want, free.get(o.id)!);
      if (n > 0) {
        place(o.id, res, n, o.y);
        want -= n;
      }
    }
    out.noSlot[res] = want;
  }
  // Spare workers: best value free slot. Food first while the player has little food.
  while (workers > 0) {
    let best: { id: string; res: Resource; y: number; v: number } | null = null;
    for (const id of owned) {
      if (free.get(id)! <= 0) continue;
      for (const res of RESOURCES) {
        const y = yieldPer(s, p, id, res);
        if (y <= 0) continue;
        const v = y * VALUE[res] * (res === 'food' ? 1.5 : 1);
        if (!best || v > best.v) best = { id, res, y, v };
      }
    }
    if (!best) break;
    place(best.id, best.res, 1, best.y);
    out.spare++;
  }
  out.idle = workers;
  return out;
}
