// Rules and map data for World Civilizations v3. All numbers come from data/war/rules/*.json.
// Maps are registered by id so the engine can run on the generated Crown of Ten or on a test fixture.
import economyJson from '../../data/war/rules/economy.json';
import unitsJson from '../../data/war/rules/units.json';
import buildingsJson from '../../data/war/rules/buildings.json';
import warJson from '../../data/war/rules/war.json';
import realmRulesJson from '../../data/war/rules/realms.json';
import crownMapJson from '../../data/war/map.json';
import type {
  AgeDef, BuildingDef, RealmEdge, BuildingType, Good, MapDef, PaceId, ProvinceDef, Resource, SeaDef, TechTrack, Terrain, UnitDef, UnitType,
} from './types';

export { NEUTRAL } from './types';

export const ECONOMY = economyJson;
export const UNIT_RULES = unitsJson;
export const BUILDING_RULES = buildingsJson;
export const WAR = warJson;

export const RESOURCES = economyJson.resources as Resource[];
export const GOODS = economyJson.market.goods as Good[];
export const RESOURCE_NAMES = economyJson.resourceNames as Record<Resource, string>;
export const RESOURCE_AGE = economyJson.resourceAge as Record<Resource, number>;
export const AGES = economyJson.ages as unknown as AgeDef[];
export const UNITS = unitsJson.units as unknown as Record<UnitType, UnitDef>;
export const UNIT_TYPES = Object.keys(UNITS) as UnitType[];
export const BUILDINGS = buildingsJson.buildings as unknown as Record<BuildingType, BuildingDef>;
export const BUILDING_TYPES = Object.keys(BUILDINGS) as BuildingType[];
export const TECH_TRACKS = Object.keys(economyJson.research.tracks) as TechTrack[];
export const PACES = economyJson.paces as Record<PaceId, { name: string; rounds: number; roundScale: number; costScale: number; experimental?: string }>;
export const TERRAINS = economyJson.terrains as Terrain[];
/** Realm edges by realm id (data/war/rules/realms.json). */
export const REALM_EDGES = realmRulesJson.edges as unknown as Record<string, RealmEdge>;

export const emptyStock = (): Record<Resource, number> => ({ food: 0, wood: 0, stone: 0, metal: 0, gold: 0, oil: 0, rare: 0 });

// ---------- map registry ----------

export interface MapIndex {
  map: MapDef;
  province: Map<string, ProvinceDef>;
  sea: Map<string, SeaDef>;
  /** Land neighbours of a province (links). */
  land: Map<string, string[]>;
  /** All neighbours: land links, coasts and sea links. */
  all: Map<string, string[]>;
  landIds: string[];
  capitals: Map<string, string>; // realm id -> capital province id
}

const registry = new Map<string, MapIndex>();
const hopCache = new Map<string, Map<string, Map<string, number>>>();

/** Accepts the generated map.json (map package format). Returns null for the old v2 world map. */
export function normalizeMap(raw: unknown, fallbackId = 'crown'): MapDef | null {
  const m = raw as Partial<MapDef> & { seaZones?: unknown; width?: number; height?: number };
  if (!m || !Array.isArray(m.provinces) || !Array.isArray(m.seas)) return null;
  if (!m.provinces.every((p) => typeof (p as ProvinceDef).terrain === 'string' && 'region' in (p as object))) return null;
  const provinces = m.provinces as ProvinceDef[];
  const homelands = m.homelands ?? [...new Set(provinces.filter((p) => p.capital && p.realm).map((p) => p.realm as string))];
  return {
    id: m.id ?? fallbackId,
    name: m.name ?? 'The Crown of Ten',
    size: m.size ?? { width: m.width ?? 100, height: m.height ?? 100 },
    provinces,
    seas: m.seas as SeaDef[],
    homelands,
    variantSlots: m.variantSlots ?? {},
    gaps: m.gaps ?? [],
  };
}

export function registerMap(map: MapDef): MapIndex {
  const province = new Map(map.provinces.map((p) => [p.id, p]));
  const sea = new Map(map.seas.map((z) => [z.id, z]));
  const land = new Map<string, string[]>();
  const all = new Map<string, string[]>();
  for (const p of map.provinces) {
    land.set(p.id, [...p.links]);
    all.set(p.id, [...p.links, ...p.coast]);
  }
  for (const z of map.seas) all.set(z.id, [...z.links, ...z.coast]);
  const capitals = new Map<string, string>();
  for (const p of map.provinces) if (p.capital && p.realm) capitals.set(p.realm, p.id);
  const index: MapIndex = { map, province, sea, land, all, landIds: map.provinces.map((p) => p.id), capitals };
  registry.set(map.id, index);
  hopCache.delete(map.id);
  return index;
}

/** The generated Crown of Ten map, or null until the map package has written data/war/map.json in the v3 format. */
export const CROWN_MAP: MapDef | null = normalizeMap(crownMapJson);
if (CROWN_MAP) registerMap(CROWN_MAP);
export const DEFAULT_MAP_ID = CROWN_MAP?.id ?? 'crown';

export function mapIndex(mapId: string): MapIndex {
  const idx = registry.get(mapId);
  if (!idx) throw new Error(`Map "${mapId}" is not registered. Call registerMap first.`);
  return idx;
}

export const hasMap = (mapId: string) => registry.has(mapId);

// ---------- graph helpers ----------


/** Hop distances from a place over the chosen graph ('land' = land links only, 'all' = land, coasts and sea). */
export function hopsFrom(mapId: string, from: string, graph: 'land' | 'all' = 'all'): Map<string, number> {
  let byMap = hopCache.get(mapId);
  if (!byMap) hopCache.set(mapId, (byMap = new Map()));
  const key = `${graph}:${from}`;
  let d = byMap.get(key);
  if (d) return d;
  const idx = mapIndex(mapId);
  const adj = graph === 'land' ? idx.land : idx.all;
  d = new Map([[from, 0]]);
  const queue = [from];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const n of adj.get(cur) ?? []) {
      if (!d.has(n)) {
        d.set(n, d.get(cur)! + 1);
        queue.push(n);
      }
    }
  }
  byMap.set(key, d);
  return d;
}

export const hopDistance = (mapId: string, a: string, b: string, graph: 'land' | 'all' = 'all') =>
  hopsFrom(mapId, a, graph).get(b) ?? Infinity;
