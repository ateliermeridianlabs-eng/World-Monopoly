// War layer: supply and attrition (spec 10). Own and allied provinces and provinces bordering them are in supply.
// Land units outside supply lose units each round (more in winter, none in summer) and fight at -1.
// Rebels ignore supply. Ships and aircraft never need supply.
import { UNITS, WAR, mapIndex } from '../data';
import type { Unit, WarState } from '../types';
import type { RoundContext } from './context';
import { areAllied } from './diplomacy';
import { SUMMER, WINTER, seasonOf } from './season';
import { playerById } from './state';
import { casualtyValue } from './combat';

const friendly = (s: WarState, playerId: string, province: string) => {
  const owner = s.provinces[province]?.owner;
  return !!owner && (owner === playerId || areAllied(s, owner, playerId));
};

/** Is this place in supply for the player (own or allied province, or bordering one)? Sea zones: always. */
export function inSupply(s: WarState, playerId: string, at: string): boolean {
  const idx = mapIndex(s.mapId);
  const def = idx.province.get(at);
  if (!def) return true;
  if (s.players.find((p) => p.id === playerId)?.rebel) return true;
  if (friendly(s, playerId, at)) return true;
  return def.links.some((n) => friendly(s, playerId, n));
}

export function attritionThisRound(round: number): number {
  const season = seasonOf(round);
  if (season === SUMMER) return WAR.supply.summerAttrition;
  if (season === WINTER) return WAR.supply.winterAttrition;
  return WAR.supply.attrition;
}

/** Upkeep step: every stack of land units outside supply loses units (cheapest first, never the Chief). */
export function applySupply(s: WarState, ctx: RoundContext): void {
  const loss = attritionThisRound(s.round);
  if (loss <= 0) return;
  const idx = mapIndex(s.mapId);
  const stacks = new Map<string, Unit[]>();
  for (const u of s.units) {
    if (UNITS[u.type].domain !== 'land' || u.type === 'chief' || !idx.province.has(u.at)) continue;
    const key = `${u.owner}@${u.at}`;
    (stacks.get(key) ?? stacks.set(key, []).get(key)!).push(u);
  }
  const gone = new Set<number>();
  for (const [key, units] of [...stacks.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const [owner, at] = key.split('@');
    if (inSupply(s, owner, at)) continue;
    const victims = [...units].sort((a, b) => casualtyValue(a.type) - casualtyValue(b.type) || a.id - b.id).slice(0, loss);
    for (const v of victims) gone.add(v.id);
    const p = playerById(s, owner);
    ctx.event(p.id, {
      kind: 'lost',
      text: `${victims.length} ${victims.length === 1 ? 'unit' : 'units'} lost to attrition in ${idx.province.get(at)!.name} (out of supply).`,
      at,
    });
  }
  if (gone.size) s.units = s.units.filter((u) => !gone.has(u.id));
}
