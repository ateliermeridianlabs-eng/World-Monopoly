// Construction with crews and build time (spec 7).
import { BUILDINGS, BUILDING_RULES, mapIndex } from '../data';
import type { BuildingType, WarState } from '../types';
import type { RoundContext } from './context';
import { canAfford, costText, gain, paceCost, pay, playerById } from './state';
import { hearths } from './economy';

export const crews = (s: WarState, playerId: string) => {
  const p = playerById(s, playerId);
  return BUILDING_RULES.crews.base + BUILDING_RULES.crews.perAge * p.age;
};

export const crewsBusy = (s: WarState, playerId: string) => s.queues.construction.filter((j) => j.player === playerId).length;

/** Is this building allowed in this province by terrain and settlement rules (ignoring cost, crews and limits)? */
export function canBuildHere(s: WarState, province: string, building: BuildingType): boolean {
  const def = mapIndex(s.mapId).province.get(province);
  const bd = BUILDINGS[building];
  if (!def || !bd) return false;
  const w = bd.where;
  if (w === 'any') return true;
  if (w === 'capital') return def.capital;
  if (w === 'coastal') return def.coast.length > 0;
  if (w === 'settlement') return s.provinces[province].buildings.includes('townHall');
  return w.includes(def.terrain);
}

/** Why this building cannot be started here now, or null. */
export function buildCheck(s: WarState, playerId: string, province: string, building: BuildingType): string | null {
  const p = playerById(s, playerId);
  const bd = BUILDINGS[building];
  if (!bd) return 'Unknown building.';
  const ps = s.provinces[province];
  if (!ps) return 'Unknown province.';
  if (ps.owner !== playerId) return 'You do not own this province.';
  if (p.age < bd.age) return `${bd.name} needs a later age.`;
  if (!canBuildHere(s, province, building)) return `${bd.name} cannot be built here.`;
  if (bd.onlyWithoutHearth && hearths(s, playerId) > 0) return `You already have a ${building === 'campfire' ? 'hearth' : bd.name}.`;
  const queued = s.queues.construction.filter((j) => j.province === province);
  const count = ps.buildings.filter((b) => b === building).length + queued.filter((j) => j.building === building).length;
  if (count >= bd.max) return `This province already has ${bd.max === 1 ? 'one' : bd.max}.`;
  for (const x of bd.exclusive ?? []) {
    if (ps.buildings.includes(x) || queued.some((j) => j.building === x)) return `${bd.name} cannot share a province with a ${BUILDINGS[x].name}.`;
  }
  if (building === 'campfire' && s.provinces[province].buildings.includes('townHall')) return 'This province already has a town hall.';
  if (crewsBusy(s, playerId) >= crews(s, playerId)) return `All ${crews(s, playerId)} construction crews are busy.`;
  const cost = paceCost(s, bd.cost);
  if (!canAfford(p.stock, cost)) return `Needs ${costText(cost)}.`;
  return null;
}

/** Start construction (cost paid now). Call only after buildCheck passed. */
export function startBuild(s: WarState, playerId: string, province: string, building: BuildingType) {
  const p = playerById(s, playerId);
  const bd = BUILDINGS[building];
  const cost = paceCost(s, bd.cost);
  pay(p.stock, cost);
  s.queues.construction.push({ id: s.nextId++, player: playerId, province, building, roundsLeft: Math.max(1, bd.rounds), paid: cost });
}

export function cancelCheck(s: WarState, playerId: string, job: number): string | null {
  const j = s.queues.construction.find((x) => x.id === job);
  if (!j || j.player !== playerId) return 'No such construction.';
  return null;
}

/** Cancel refunds half the cost (rounded down). */
export function cancelBuild(s: WarState, playerId: string, job: number) {
  const j = s.queues.construction.find((x) => x.id === job)!;
  const refund: typeof j.paid = {};
  for (const [r, v] of Object.entries(j.paid)) refund[r as keyof typeof refund] = Math.floor((v as number) * BUILDING_RULES.cancelRefund);
  gain(playerById(s, playerId).stock, refund);
  s.queues.construction = s.queues.construction.filter((x) => x !== j);
}

/** Upkeep: advance construction; finished buildings appear (replacing the building they upgrade). */
export function progressConstruction(s: WarState, ctx: RoundContext) {
  const idx = mapIndex(s.mapId);
  const keep = [];
  for (const j of s.queues.construction) {
    const ps = s.provinces[j.province];
    if (ps.owner !== j.player) {
      ctx.event(j.player, { kind: 'info', text: `Construction of ${BUILDINGS[j.building].name} stopped: the province was lost.`, at: j.province });
      continue;
    }
    j.roundsLeft--;
    if (j.roundsLeft > 0) {
      keep.push(j);
      continue;
    }
    const bd = BUILDINGS[j.building];
    if (bd.replaces) {
      const i = ps.buildings.indexOf(bd.replaces);
      if (i >= 0) ps.buildings.splice(i, 1);
    }
    ps.buildings.push(j.building);
    ctx.event(j.player, { kind: 'built', text: `${bd.name} finished in ${idx.province.get(j.province)?.name ?? j.province}.`, at: j.province });
    // A campfire built by a player without a capital (Rebels) makes that province their capital.
    const p = playerById(s, j.player);
    if (bd.hearth && !p.capital) {
      p.capital = j.province;
      if (p.rebel) {
        p.rebel = false;
        ctx.news({ kind: 'rebel', text: `${p.name} has refounded a realm.`, players: [p.id] });
      }
    }
  }
  s.queues.construction = keep;
}
