// Realm edges: each realm's own always-on ability (data/war/rules/realms.json). Homelands differ in terrain and edge;
// the map check scores land plus edge per seat so the totals stay close. Realms without an edge (test maps) get none.
import { REALM_EDGES } from '../data';
import type { Cost, Domain, PlayerState, RealmEdge, Resource, Terrain, UnitType } from '../types';

export function realmEdge(p: Pick<PlayerState, 'realm'>): RealmEdge | null {
  return REALM_EDGES[p.realm] ?? null;
}

type NumKey = 'homeDefense' | 'command' | 'gold' | 'research' | 'sellSpread' | 'claimDiscount' | 'unitMetalDiscount' | 'winterFoodRelief';

/** A numeric edge effect (0 when the realm has none). */
export function edgeNumber(p: Pick<PlayerState, 'realm'>, key: NumKey): number {
  const v = realmEdge(p)?.effects[key];
  return typeof v === 'number' ? v : 0;
}

/** A Cost-shaped edge effect (storage, workerBonus). */
export function edgeCost(p: Pick<PlayerState, 'realm'>, key: 'storage' | 'workerBonus'): Cost {
  return realmEdge(p)?.effects[key] ?? {};
}

/** Extra output per worker on this terrain for this resource. */
export function edgeTerrainBonus(p: Pick<PlayerState, 'realm'>, terrain: Terrain, res: Resource): number {
  return realmEdge(p)?.effects.terrainBonus?.[terrain]?.[res] ?? 0;
}

/** Extra attack or defense for a unit type of this domain. */
export function edgeUnitBonus(p: Pick<PlayerState, 'realm'>, type: UnitType, domain: Domain, side: 'attack' | 'defense'): number {
  let n = 0;
  for (const b of realmEdge(p)?.effects.unitBonus ?? []) {
    if ((b.types && b.types.includes(type)) || (b.domain && b.domain === domain)) n += b[side] ?? 0;
  }
  return n;
}
