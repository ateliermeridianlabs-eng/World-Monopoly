import mapJson from '../../data/war/map.json';
import nationsJson from '../../data/war/nations.json';
import rulesJson from '../../data/war/rules.json';
import type { AgeDef, BuildingDef, BuildingType, Cost, Goods, NationDef, ProvinceDef, Resource, SeaZoneDef, TechTrack, Terrain, UnitDef, UnitType } from './types';

export const NEUTRAL = 'neutral';
export const WAR_RULES = rulesJson;
export const RESOURCES = rulesJson.resources as Resource[];
export const GOODS = RESOURCES.filter((r) => r !== 'money') as Goods[];
export const UNITS = rulesJson.units as Record<UnitType, UnitDef>;
export const UNIT_TYPES = Object.keys(UNITS) as UnitType[];
export const BUILDINGS = rulesJson.buildings as Record<BuildingType, BuildingDef>;
export const BUILDING_TYPES = Object.keys(BUILDINGS) as BuildingType[];
export const AGES = rulesJson.ages as AgeDef[];
export const TECH_TRACKS = Object.keys(rulesJson.tech.tracks) as TechTrack[];
export const NATIONS = nationsJson.nations as NationDef[];
export const PROVINCES = mapJson.provinces as ProvinceDef[];
export const SEA_ZONES = mapJson.seaZones as SeaZoneDef[];
export const MAP_SIZE = { width: mapJson.width, height: mapJson.height };

/** Cities are fertile plains; a rural province is its deposit, or farmland without one. */
export const terrainOf = (p: ProvinceDef): Terrain => (p.kind === 'city' ? 'plains' : p.deposit ?? 'farmland');
/** What one villager gathers per turn in this province, before tools and buildings. */
export const yieldOf = (p: ProvinceDef): Cost => (rulesJson.terrain as unknown as Record<Terrain, Cost>)[terrainOf(p)];

export const provinceById = new Map(PROVINCES.map((p) => [p.id, p]));
export const zoneById = new Map(SEA_ZONES.map((z) => [z.id, z]));
export const nationById = new Map(NATIONS.map((n) => [n.id, n]));
export const isSea = (id: string) => zoneById.has(id);

// Hop distance on the whole map (land borders, coasts and sea links), used for air range.
const neighbours = new Map<string, string[]>();
for (const p of PROVINCES) neighbours.set(p.id, [...p.links, ...p.coast]);
for (const z of SEA_ZONES) neighbours.set(z.id, [...z.links, ...z.coast]);
const hopCache = new Map<string, Map<string, number>>();
export function hops(from: string): Map<string, number> {
  let d = hopCache.get(from);
  if (d) return d;
  d = new Map([[from, 0]]);
  const queue = [from];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const n of neighbours.get(cur) ?? []) {
      if (!d.has(n)) {
        d.set(n, d.get(cur)! + 1);
        queue.push(n);
      }
    }
  }
  hopCache.set(from, d);
  return d;
}
export const hopDistance = (a: string, b: string) => hops(a).get(b) ?? Infinity;
