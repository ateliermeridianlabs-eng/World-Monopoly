// War layer: no elimination (spec 12). A player with no provinces becomes a Rebel: a band (the Chief plus their best
// land units) appears in wild land near home, pays no upkeep, ignores supply, is at war with the player who took
// their last province (+1 attack against them). Claiming a province and building a campfire refounds the realm
// (core engine: build.ts). A wiped-out band returns after respawnRounds.
import { UNITS, UNIT_TYPES, WAR, hopDistance, mapIndex } from '../data';
import { NEUTRAL } from '../types';
import type { PlayerState, UnitType, WarState } from '../types';
import type { RoundContext } from './context';
import { rebelWar } from './diplomacy';
import { addUnit, gain, ownedProvinces } from './state';

const R = WAR.rebels;

/** Best land unit type the player's age allows (highest attack plus defense, later age on ties). */
export function bestLandUnit(age: number): UnitType {
  const pool = UNIT_TYPES.filter((t) => {
    const d = UNITS[t];
    return d.domain === 'land' && d.age <= age && d.builtAt.length > 0 && !d.noAttack && !d.siege && d.claims;
  });
  pool.sort((a, b) => UNITS[b].attack + UNITS[b].defense - (UNITS[a].attack + UNITS[a].defense) || UNITS[b].age - UNITS[a].age || (a < b ? -1 : 1));
  return pool[0] ?? 'clubman';
}

/** Where a band appears: empty wild land (no tribe, no units), home realm first, nearest to the old capital. */
export function bandSpot(s: WarState, p: PlayerState): string {
  const idx = mapIndex(s.mapId);
  const free = idx.landIds.filter((id) => s.provinces[id].owner === NEUTRAL && !s.tribes[id] && !s.units.some((u) => u.at === id) && idx.province.get(id)!.region !== 'isle');
  const dist = (id: string) => hopDistance(s.mapId, p.homeCapital, id);
  free.sort((a, b) => {
    const ra = idx.province.get(a)!.realm === p.realm ? 0 : 1;
    const rb = idx.province.get(b)!.realm === p.realm ? 0 : 1;
    return ra - rb || dist(a) - dist(b) || (a < b ? -1 : 1);
  });
  return free[0] ?? p.homeCapital;
}

function spawnBand(s: WarState, ctx: RoundContext, p: PlayerState) {
  const at = bandSpot(s, p);
  const chief = s.units.find((u) => u.owner === p.id && u.type === 'chief');
  if (chief) chief.at = at;
  else addUnit(s, 'chief', p.id, at, s.round + 1);
  p.chiefRespawn = 0;
  const type = bestLandUnit(p.age);
  for (let i = 0; i < R.bandUnits; i++) addUnit(s, type, p.id, at, s.round + 1);
  gain(p.stock, R.bandSupplies);
  const name = mapIndex(s.mapId).province.get(at)?.name ?? at;
  ctx.news({ kind: 'rebel', text: `${p.name}'s Rebel band rises in ${name}.`, players: [p.id] });
  ctx.event(p.id, { kind: 'rebel', text: `Your Rebel band gathers in ${name}. Claim land and build a campfire to refound your realm.`, at });
}

/** Checks step: players with no provinces become Rebels and get a band; wiped bands respawn. */
export function spawnRebels(s: WarState, ctx: RoundContext): void {
  for (const p of s.players) {
    const owned = ownedProvinces(s, p.id).length;
    if (owned > 0) continue;
    if (!p.rebel) {
      p.rebel = true;
      p.capital = null;
      p.rebelRespawn = 0;
      s.queues.landmark = s.queues.landmark.filter((j) => j.player !== p.id);
      rebelWar(s, p);
      ctx.news({ kind: 'rebel', text: `${p.name} has lost every province and fights on as a Rebel.`, players: [p.id] });
      spawnBand(s, ctx, p);
      continue;
    }
    const band = s.units.some((u) => u.owner === p.id && UNITS[u.type].domain === 'land');
    if (band) continue;
    if (!p.rebelRespawn) p.rebelRespawn = s.round + R.respawnRounds;
    else if (s.round >= p.rebelRespawn) {
      p.rebelRespawn = 0;
      spawnBand(s, ctx, p);
    }
  }
}
