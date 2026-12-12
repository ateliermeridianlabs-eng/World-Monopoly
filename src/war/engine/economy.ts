// Production, consumption, storage, shelter, growth, starvation, firewood, unit upkeep and claims (spec 3 to 5, 8, 9).
import { BUILDINGS, ECONOMY, GOODS, NEUTRAL, RESOURCES, UNITS, UNIT_RULES, WAR, emptyStock, mapIndex } from '../data';
import type { BuildingType, Cost, PlayerState, Resource, WarState } from '../types';
import { allocateLabor } from './labor';
import { hasLandmark, landmarkCostEffect, landmarkEffect, progressLandmarks } from './ages';
import type { RoundContext } from './context';
import { AUTUMN, SPRING, WINTER, seasonOf } from './season';
import { addUnit, canAfford, costText, explore, ownedProvinces, paceRound, pay, playerById, unitsOf } from './state';
import { applySupply } from './supply';
import { growTribes } from './tribes';
import { edgeNumber } from './realm';
import { command, commandUsed, progressTraining } from './train';
import { progressConstruction } from './build';

// ---------- counts ----------

export function ownedBuildings(s: WarState, playerId: string): BuildingType[] {
  const out: BuildingType[] = [];
  for (const ps of Object.values(s.provinces)) if (ps.owner === playerId) out.push(...ps.buildings);
  return out;
}

/** Soldiers that are people (eat, need shelter), including those in training. */
export function soldierPeople(s: WarState, playerId: string): number {
  let n = s.units.filter((u) => u.owner === playerId && UNITS[u.type].people).length;
  for (const j of s.queues.training) if (j.player === playerId && UNITS[j.unit].people) n += j.count;
  return n;
}

/** Population plus soldiers (what age requirements and score count). */
export const peopleCount = (s: WarState, p: PlayerState) => p.population + soldierPeople(s, p.id);

export function hearths(s: WarState, playerId: string): number {
  return ownedBuildings(s, playerId).filter((b) => BUILDINGS[b].hearth).length;
}

export function shelter(s: WarState, playerId: string): number {
  return ownedBuildings(s, playerId).reduce((n, b) => n + (BUILDINGS[b].shelter ?? 0), 0);
}

export const shelterUsed = (s: WarState, playerId: string) => peopleCount(s, playerById(s, playerId));

/** Storage cap for one resource (Infinity for gold). */
export function storageCap(s: WarState, playerId: string, res: Resource): number {
  if (res === 'gold') return Infinity;
  const p = playerById(s, playerId);
  const st = ECONOMY.storage;
  let cap = st.base + st.perAgeAboveCamp * (p.age - 1);
  for (const b of ownedBuildings(s, playerId)) cap += BUILDINGS[b].storage ?? 0;
  cap += landmarkCostEffect(s, p, 'storage')[res] ?? 0;
  return cap;
}

// ---------- production ----------

/** Winter food change for this player: base, or the Granary Mound's, eased by a realm edge (never above 0). */
export function winterFoodFactor(s: WarState, p: PlayerState): number {
  const base = hasLandmark(s, p, 'granaryMound') ? landmarkEffect(s, p, 'winterFood') : ECONOMY.seasons.winterFood;
  return Math.min(0, base + edgeNumber(p, 'winterFoodRelief'));
}

export interface ProductionPreview {
  /** Gross production this round with season, difficulty and capital-loss modifiers. */
  produced: Record<Resource, number>;
  /** Food eaten, firewood, oil burned, unit upkeep. */
  consumed: Record<Resource, number>;
  research: number;
  /** Net change (produced - consumed), before storage caps and starvation. */
  net: Record<Resource, number>;
  firewoodNeeded: number;
}

function difficultyYield(p: PlayerState): number {
  if (p.kind !== 'bot' && !p.botControlled) return 1;
  return (ECONOMY.botDifficultyYield as Record<string, number>)[p.difficulty] ?? 1;
}

/** Gold upkeep and oil upkeep for units (with over-Command doubling), overextension and the Reckoning. */
export function upkeepPreview(s: WarState, playerId: string): Cost {
  const p = playerById(s, playerId);
  const out: Cost = { gold: 0, oil: 0 };
  const units = unitsOf(s, playerId);
  const over = Math.max(0, commandUsed(s, playerId) - command(s, playerId));
  const sorted = [...units].sort((a, b) => (UNITS[b.type].upkeep.gold ?? 0) - (UNITS[a.type].upkeep.gold ?? 0));
  let overLeft = over;
  for (const u of sorted) {
    const def = UNITS[u.type];
    let k = 1;
    if (overLeft > 0 && def.command > 0) {
      k = UNIT_RULES.upkeep.overCapFactor;
      overLeft -= def.command;
    }
    for (const [r, v] of Object.entries(def.upkeep) as [Resource, number][]) out[r] = (out[r] ?? 0) + v * k;
  }
  const owned = ownedProvinces(s, playerId).length;
  out.gold! += Math.max(0, owned - ECONOMY.overextension.freeProvinces) * ECONOMY.overextension.goldPerExtra;
  if (s.round >= paceRound(s, WAR.reckoning.fromRound)) out.gold = Math.ceil(out.gold! * WAR.reckoning.upkeepFactor);
  if (p.rebel) return { gold: 0, oil: 0 };
  return out;
}

export function productionPreview(s: WarState, playerId: string): ProductionPreview {
  const p = playerById(s, playerId);
  const alloc = allocateLabor(s, playerId);
  const produced = emptyStock();
  const consumed = emptyStock();
  const season = seasonOf(s.round);
  const k = difficultyYield(p) * (p.halfProductionUntil >= s.round ? 0.5 : 1);
  for (const r of RESOURCES) produced[r] = alloc.output[r];
  if (season === AUTUMN) produced.food *= 1 + ECONOMY.seasons.autumnFood;
  if (season === WINTER) {
    const pen = winterFoodFactor(s, p);
    produced.food *= 1 + pen;
  }
  // Flat income.
  let research = ECONOMY.flatIncome.baseResearch;
  let oilLeft = p.stock.oil;
  const goldOpen = p.age >= ECONOMY.resourceAge.gold;
  const idx = mapIndex(s.mapId);
  for (const id of ownedProvinces(s, playerId)) {
    const def = idx.province.get(id);
    if (goldOpen && def?.region === 'throne') produced.gold += ECONOMY.flatIncome.throneGold;
    if (goldOpen && def?.region === 'isle') produced.gold += ECONOMY.flatIncome.isleGold;
    for (const b of s.provinces[id].buildings) {
      const bd = BUILDINGS[b];
      research += bd.research ?? 0;
      if (!goldOpen) continue;
      if (bd.burns) {
        const need = bd.burns.oil ?? 0;
        if (oilLeft >= need) {
          oilLeft -= need;
          consumed.oil += need;
          produced.gold += bd.gold ?? 0;
        } else produced.gold += bd.unpoweredGold ?? 0;
      } else produced.gold += bd.gold ?? 0;
    }
  }
  if (goldOpen) produced.gold += landmarkEffect(s, p, 'gold');
  research += landmarkEffect(s, p, 'research');
  for (const r of RESOURCES) produced[r] = Math.floor(produced[r] * k);
  // Food and firewood.
  const eaters = p.population + s.units.filter((u) => u.owner === playerId && UNITS[u.type].people && UNITS[u.type].eats !== false).length;
  consumed.food += eaters * ECONOMY.food.perPerson;
  let firewoodNeeded = 0;
  if (season === WINTER) {
    firewoodNeeded = Math.ceil(eaters / ECONOMY.firewood.peoplePerWood);
    consumed.wood += firewoodNeeded;
  }
  if (!p.rebel) {
    const up = upkeepPreview(s, playerId);
    consumed.gold += up.gold ?? 0;
    consumed.oil += up.oil ?? 0;
  }
  const net = emptyStock();
  for (const r of RESOURCES) net[r] = produced[r] - consumed[r];
  return { produced, consumed, research, net, firewoodNeeded };
}

// ---------- claims ----------

/** Underdogs: the lowest-scoring players pay less to claim (only with more players than underdog slots). */
function isUnderdog(s: WarState, playerId: string): boolean {
  const c = ECONOMY.claims;
  if (s.players.length <= c.underdogCount) return false;
  const ranked = [...s.players].sort((a, b) => a.score - b.score || b.seat - a.seat);
  return ranked.slice(0, c.underdogCount).some((p) => p.id === playerId);
}

export function claimCost(s: WarState, playerId: string): Cost {
  const p = playerById(s, playerId);
  const c = ECONOMY.claims;
  const owned = ownedProvinces(s, playerId).length;
  const cost: Cost = { wood: c.baseWood + c.woodPerExtra * Math.max(0, owned - c.freeProvinces) };
  if (p.age >= c.goldFromAge) {
    const g = c.goldPerExtra * Math.max(0, owned - c.goldFreeProvinces);
    if (g > 0) cost.gold = g;
  }
  if (isUnderdog(s, playerId)) for (const k of Object.keys(cost) as Resource[]) cost[k] = Math.ceil(cost[k]! * c.underdogFactor);
  const off = edgeNumber(p, 'claimDiscount');
  if (off) for (const k of Object.keys(cost) as Resource[]) cost[k] = Math.ceil(cost[k]! * (1 - off));
  return cost;
}

/** Claim step (after movement): wild land where a player's claiming unit stands becomes theirs if they can pay. */
export function resolveClaims(s: WarState, ctx: RoundContext) {
  const idx = mapIndex(s.mapId);
  for (const pid of s.initiative) {
    const p = playerById(s, pid);
    const spots = [...new Set(s.units.filter((u) => u.owner === pid && UNITS[u.type].claims && idx.province.has(u.at)).map((u) => u.at))].sort();
    for (const at of spots) {
      if (s.provinces[at].owner !== NEUTRAL || s.tribes[at]) continue;
      if (s.units.some((u) => u.at === at && u.owner !== pid)) continue;
      const def = idx.province.get(at)!;
      const touches = def.links.some((n) => s.provinces[n]?.owner === pid) || def.coast.length > 0;
      if (!touches && ownedProvinces(s, pid).length > 0) continue;
      const cost = claimCost(s, pid);
      if (!canAfford(p.stock, cost)) {
        ctx.event(pid, { kind: 'claimFailed', text: `Could not claim ${def.name}: needs ${costText(cost)}.`, at });
        continue;
      }
      pay(p.stock, cost);
      s.provinces[at].owner = pid;
      explore(p, at);
      ctx.event(pid, { kind: 'claimed', text: `Claimed ${def.name} for ${costText(cost)}.`, at });
      if (def.region === 'gate' || def.region === 'throne') ctx.news({ kind: 'crown', text: `${p.name} holds ${def.name}.`, players: [pid] });
    }
  }
}

// ---------- upkeep ----------

function loseSoldiers(s: WarState, playerId: string, n: number): number {
  const cost = (t: string) => Object.values(UNITS[t as keyof typeof UNITS].cost).reduce((a, b) => a + (b ?? 0), 0);
  const soldiers = s.units
    .filter((u) => u.owner === playerId && UNITS[u.type].people && UNITS[u.type].eats !== false)
    .sort((a, b) => cost(a.type) - cost(b.type) || a.id - b.id);
  const gone = soldiers.slice(0, n).map((u) => u.id);
  s.units = s.units.filter((u) => !gone.includes(u.id));
  return gone.length;
}

/** Upkeep step for every player, then the war layer's supply and tribe steps. */
export function upkeep(s: WarState, ctx: RoundContext) {
  const season = seasonOf(s.round);
  for (const pid of s.initiative) {
    const p = playerById(s, pid);
    const rep = (s.reports[pid] = s.reports[pid] ?? emptyReport(s.round));
    const prev = productionPreview(s, pid);
    for (const r of RESOURCES) p.stock[r] += prev.produced[r];
    p.research += prev.research;
    // Oil burned by factories, unit upkeep in gold and oil.
    p.stock.oil -= prev.consumed.oil;
    p.stock.gold -= prev.consumed.gold;
    let unpaid = false;
    if (p.stock.gold < 0 || p.stock.oil < 0) {
      unpaid = true;
      p.stock.gold = Math.max(0, p.stock.gold);
      p.stock.oil = Math.max(0, p.stock.oil);
    }
    if (unpaid) {
      p.unpaidRounds++;
      ctx.event(pid, { kind: 'unpaid', text: 'Upkeep unpaid: units with upkeep fight at -1 and cannot move.' });
      if (p.unpaidRounds >= UNIT_RULES.upkeep.disbandAfter) {
        const paid = s.units
          .filter((u) => u.owner === pid && Object.keys(UNITS[u.type].upkeep).length)
          .sort((a, b) => (UNITS[b.type].upkeep.gold ?? 0) - (UNITS[a.type].upkeep.gold ?? 0) || b.id - a.id)[0];
        if (paid) {
          s.units = s.units.filter((u) => u.id !== paid.id);
          ctx.event(pid, { kind: 'disbanded', text: `A ${UNITS[paid.type].name} disbanded for lack of pay.`, at: paid.at });
        }
      }
    } else p.unpaidRounds = 0;
    // Firewood: missing wood costs extra food.
    let foodNeed = prev.consumed.food;
    if (season === WINTER && prev.firewoodNeeded > 0) {
      const burn = Math.min(prev.firewoodNeeded, Math.max(0, p.stock.wood));
      p.stock.wood -= burn;
      const missing = prev.firewoodNeeded - burn;
      if (missing > 0) {
        foodNeed += missing * ECONOMY.firewood.foodPerMissingWood;
        ctx.event(pid, { kind: 'info', text: `Not enough firewood: ${missing} extra food burned for warmth.` });
      }
    }
    p.stock.food -= foodNeed;
    // Starvation.
    p.starving = false;
    let starved = 0;
    if (p.stock.food < 0) {
      const missing = -p.stock.food;
      p.stock.food = 0;
      p.starving = true;
      let lose = Math.ceil(missing / ECONOMY.starvation.foodPerPersonLost);
      const soldiers = loseSoldiers(s, pid, lose);
      lose -= soldiers;
      const fromPop = Math.max(0, Math.min(lose, p.population - ECONOMY.starvation.minPopulation));
      p.population -= fromPop;
      starved = soldiers + fromPop;
      if (starved > 0) {
        s.stats.starvation += starved;
        ctx.event(pid, { kind: 'starved', text: `Famine: ${starved} ${starved === 1 ? 'person' : 'people'} starved.` });
      }
    }
    rep.starved += starved;
    // Growth.
    const foodIncome = prev.produced.food - foodNeed;
    let grown = 0;
    if (p.growth && season !== WINTER && !p.rebel && foodIncome > 0) {
      const g = ECONOMY.growth;
      let births = hearths(s, pid) * g.perHearth;
      if (season === SPRING && p.stock.food >= g.springMinFood) births += hearths(s, pid) * g.springBonus;
      for (let i = 0; i < births; i++) {
        if (shelterUsed(s, pid) >= shelter(s, pid)) break;
        if (p.stock.food < g.minFood || p.stock.food < g.cost) break;
        p.stock.food -= g.cost;
        p.population++;
        grown++;
      }
      if (grown) ctx.event(pid, { kind: 'grew', text: `${grown} new ${grown === 1 ? 'person joins' : 'people join'} your people.` });
    }
    rep.grown += grown;
    for (const r of RESOURCES) {
      if (prev.produced[r]) rep.produced[r] = (rep.produced[r] ?? 0) + prev.produced[r];
      const used = r === 'food' ? foodNeed + grown * ECONOMY.growth.cost : prev.consumed[r];
      if (used) rep.consumed[r] = (rep.consumed[r] ?? 0) + used;
    }
  }
  progressConstruction(s, ctx);
  progressTraining(s, ctx);
  progressLandmarks(s, ctx);
  applySupply(s, ctx);
  growTribes(s, ctx);
  // Chief: returns to the capital some rounds after dying.
  for (const p of s.players) {
    const alive = s.units.some((u) => u.owner === p.id && u.type === 'chief');
    if (alive) {
      p.chiefRespawn = 0;
      continue;
    }
    if (!p.chiefRespawn) p.chiefRespawn = s.round + UNIT_RULES.chief.respawnRounds;
    else if (s.round >= p.chiefRespawn && p.capital && s.provinces[p.capital]?.owner === p.id) {
      addUnit(s, 'chief', p.id, p.capital);
      p.chiefRespawn = 0;
      ctx.event(p.id, { kind: 'chief', text: 'Your Chief has returned to the capital.', at: p.capital });
    }
  }
  // Storage caps: anything over is wasted.
  for (const p of s.players) {
    const rep = s.reports[p.id];
    for (const r of GOODS) {
      const cap = storageCap(s, p.id, r);
      if (p.stock[r] > cap) {
        const lost = p.stock[r] - cap;
        p.stock[r] = cap;
        rep.wasted[r] = (rep.wasted[r] ?? 0) + lost;
        ctx.event(p.id, { kind: 'wasted', text: `${lost} ${ECONOMY.resourceNames[r]} wasted: storage is full (cap ${cap}).` });
      }
    }
    for (const r of RESOURCES) p.stock[r] = Math.max(0, Math.round(p.stock[r] * 100) / 100);
  }
}

export function emptyReport(round: number) {
  return { round, produced: {}, consumed: {}, wasted: {}, starved: 0, grown: 0, events: [], battles: [] } as WarState['reports'][string];
}
