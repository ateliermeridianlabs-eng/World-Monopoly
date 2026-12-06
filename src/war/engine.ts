// War game rules engine. Pure functions over WarState: no DOM, no clock, seeded RNG.
// apply(state, action) returns a new state or throws a WarError with a player-readable message.
import { randomInt } from '../engine/rng';
import {
  BUILDINGS, GOODS, NATIONS, NEUTRAL, PROVINCES, RESOURCES, SEA_ZONES, TECH_TRACKS, UNITS, WAR_RULES,
  hopDistance, isSea, nationById, provinceById, zoneById,
} from './data';
import type {
  Action, Battle, BuildingType, Cost, Goods, Player, PlayerSetup, ProvinceDef, Stock, TechTrack, Unit, UnitType, WarState,
} from './types';

export class WarError extends Error {}
const fail = (msg: string): never => {
  throw new WarError(msg);
};

const R = WAR_RULES;
const emptyStock = (): Stock => ({ money: 0, oil: 0, gas: 0, metals: 0, rareEarths: 0 });
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

// ---------- setup ----------

export function createWar(setup: PlayerSetup[], seed = Date.now() | 0, roundLimit = R.victory.roundLimit): WarState {
  if (setup.length < 2) fail('Pick at least 2 nations.');
  const picked = new Set(setup.map((s) => s.nation));
  if (picked.size !== setup.length) fail('Each player needs a different nation.');
  for (const s of setup) if (!nationById.has(s.nation)) fail(`Unknown nation ${s.nation}.`);

  const state: WarState = {
    version: 1,
    rng: seed,
    round: 1,
    roundLimit,
    turn: 0,
    players: setup.map((s, i) => ({
      id: `p${i + 1}`,
      name: s.name,
      nation: s.nation,
      bot: s.bot,
      alive: true,
      res: { ...emptyStock(), ...R.start.resources },
      rp: 0,
      tech: { land: 0, naval: 0, air: 0, industry: 0 },
      unpaid: false,
      noFuel: false,
      econStreak: 0,
      transportUsed: {},
    })),
    provinces: {},
    units: [],
    nextUnitId: 1,
    prices: { ...R.market.basePrice },
    deals: [],
    nextDealId: 1,
    log: [],
    lastBattle: null,
    stats: { battles: 0, captures: 0 },
    winner: null,
    winReason: null,
  };

  const ownerOfNation = new Map(state.players.map((p) => [p.nation, p.id]));
  for (const p of PROVINCES) {
    const owner = ownerOfNation.get(p.nation) ?? NEUTRAL;
    state.provinces[p.id] = { owner, buildings: [] };
    const list = owner === NEUTRAL
      ? (p.capital ? R.start.neutral.capital : p.kind === 'city' ? R.start.neutral.city : R.start.neutral.rural)
      : p.capital ? R.start.capitalUnits : p.kind === 'city' ? R.start.cityUnits : [];
    for (const t of list) addUnit(state, t as UnitType, owner, p.id, 0);
  }
  for (const pl of state.players) {
    const cap = capitalOf(pl.nation);
    for (const b of R.start.capitalBuildings as BuildingType[]) {
      if (canPlace(cap, b)) state.provinces[cap.id].buildings.push(b);
    }
    const port = cap.coast.length ? cap : PROVINCES.find((p) => p.nation === pl.nation && p.coast.length);
    if (port) for (const t of R.start.fleet) addUnit(state, t as UnitType, pl.id, port.coast[0], 0);
  }
  log(state, `War begins: ${state.players.map((p) => `${p.name} (${nationById.get(p.nation)!.name})`).join(', ')}.`);
  startTurn(state);
  return state;
}

function capitalOf(nation: string): ProvinceDef {
  return provinceById.get(nationById.get(nation)!.capital)!;
}

function addUnit(state: WarState, type: UnitType, owner: string, at: string, movesLeft: number): Unit {
  const u: Unit = { id: state.nextUnitId++, type, owner, at, hp: UNITS[type].hp, movesLeft };
  state.units.push(u);
  return u;
}

function log(state: WarState, line: string) {
  state.log.push(`R${state.round}: ${line}`);
  if (state.log.length > 200) state.log.splice(0, state.log.length - 200);
}

// ---------- queries ----------

export const currentPlayer = (s: WarState): Player => s.players[s.turn];
export const playerById = (s: WarState, id: string) => s.players.find((p) => p.id === id);
export const unitsAt = (s: WarState, at: string) => s.units.filter((u) => u.at === at);
export const ownedProvinces = (s: WarState, owner: string) => PROVINCES.filter((p) => s.provinces[p.id].owner === owner);

export function canPlace(p: ProvinceDef, b: BuildingType): boolean {
  const where = BUILDINGS[b].where;
  if (where === 'city') return p.kind === 'city';
  if (where === 'deposit') return p.deposit !== null;
  if (where === 'coast') return p.coast.length > 0;
  return true;
}

function hasBuilding(s: WarState, province: string, b: BuildingType) {
  return s.provinces[province].buildings.includes(b);
}

/** Money a province yields its owner this turn before building effects. */
export function provinceGdp(s: WarState, p: ProvinceDef): number {
  const owner = playerById(s, s.provinces[p.id].owner);
  let gdp = p.kind === 'city'
    ? R.economy.cityGdp.base + Math.round(p.price / R.economy.cityGdp.perPrice)
    : p.deposit === null ? R.economy.farmlandGdp : R.economy.ruralGdp;
  if (p.capital) gdp += R.economy.capitalBonus;
  if (owner && owner.nation !== p.nation) gdp = Math.round(gdp * R.economy.occupiedShare);
  return gdp;
}

export interface Income {
  gross: Stock;
  upkeep: Stock;
  research: number;
}

export function income(s: WarState, playerId: string): Income {
  const pl = playerById(s, playerId)!;
  const gross = emptyStock();
  const upkeep = emptyStock();
  let research = R.economy.baseResearch;
  const ind = pl.tech.industry;
  let factories = 0;
  for (const p of ownedProvinces(s, playerId)) {
    gross.money += provinceGdp(s, p);
    const st = s.provinces[p.id];
    if (p.deposit) {
      gross[p.deposit] += R.economy.depositBase;
      if (st.buildings.includes('extractor')) gross[p.deposit] += BUILDINGS.extractor.output! + R.tech.industry.extractorBonus[ind];
    }
    if (st.buildings.includes('factory')) factories++;
    if (st.buildings.includes('lab')) research += BUILDINGS.lab.research!;
  }
  // Factories burn gas; without it they run at reduced output.
  const gasAvail = pl.res.gas + gross.gas;
  const powered = Math.min(factories, Math.floor(gasAvail / BUILDINGS.factory.gas!));
  upkeep.gas += powered * BUILDINGS.factory.gas!;
  gross.money += powered * (BUILDINGS.factory.money! + R.tech.industry.factoryBonus[ind]) + (factories - powered) * BUILDINGS.factory.unpoweredMoney!;
  const cap = capitalOf(pl.nation);
  if (s.provinces[cap.id].owner !== playerId) gross.money = Math.round(gross.money * R.economy.capitalLostShare);
  for (const u of s.units) {
    if (u.owner !== playerId) continue;
    for (const [r, n] of Object.entries(UNITS[u.type].upkeep)) upkeep[r as keyof Stock] += n!;
  }
  return { gross, upkeep, research };
}

export function worldGdp(s: WarState): number {
  return PROVINCES.reduce((sum, p) => sum + provinceGdp(s, p), 0);
}

export function gdpOf(s: WarState, playerId: string): number {
  return ownedProvinces(s, playerId).reduce((sum, p) => sum + provinceGdp(s, p), 0);
}

export function unitStrength(s: WarState, u: Unit, side: 'attack' | 'defense'): number {
  const def = UNITS[u.type];
  let v = side === 'attack' ? def.attack : def.defense;
  const pl = playerById(s, u.owner);
  if (pl) {
    const track: TechTrack = def.domain === 'land' ? 'land' : def.domain === 'sea' ? 'naval' : 'air';
    v += R.tech.bonus[pl.tech[track]][side];
    if (pl.unpaid) v -= R.combat.unpaidPenalty;
    if (pl.noFuel && def.upkeep.oil && side === 'defense') v -= R.combat.fuelDefensePenalty;
  }
  return Math.max(0, Math.min(R.combat.die, v));
}

export function score(s: WarState, playerId: string): number {
  const pl = playerById(s, playerId)!;
  const techLevels = TECH_TRACKS.reduce((n, t) => n + pl.tech[t], 0);
  const military = s.units.filter((u) => u.owner === playerId).reduce((n, u) => n + (UNITS[u.type].cost.money ?? 0), 0);
  return gdpOf(s, playerId) * R.victory.score.perGdp + techLevels * R.victory.score.perTechLevel + Math.floor(military / R.victory.score.militaryDivisor);
}

// ---------- turn flow ----------

function startTurn(s: WarState) {
  const pl = currentPlayer(s);
  pl.transportUsed = {};
  const inc = income(s, pl.id);
  for (const r of RESOURCES) pl.res[r] += inc.gross[r];
  pl.rp += inc.research;
  pl.unpaid = pl.res.money < inc.upkeep.money;
  pl.noFuel = pl.res.oil < inc.upkeep.oil;
  for (const r of RESOURCES) pl.res[r] = Math.max(0, pl.res[r] - inc.upkeep[r]);
  if (pl.unpaid) {
    // Unpaid troops desert: cheapest units leave until next turn's upkeep fits this turn's income.
    const mine = s.units.filter((u) => u.owner === pl.id).sort((a, b) => (UNITS[a.type].cost.money ?? 0) - (UNITS[b.type].cost.money ?? 0) || b.id - a.id);
    let upkeep = inc.upkeep.money;
    let gone = 0;
    while (upkeep > inc.gross.money && mine.length) {
      const u = mine.shift()!;
      upkeep -= UNITS[u.type].upkeep.money ?? 0;
      s.units = s.units.filter((x) => x !== u);
      gone++;
    }
    if (gone) log(s, `${pl.name} cannot pay the army: ${gone} unit${gone > 1 ? 's' : ''} desert, the rest fight at -${R.combat.unpaidPenalty} this turn.`);
  }
  for (const u of s.units) {
    if (u.owner !== pl.id) continue;
    const def = UNITS[u.type];
    u.movesLeft = pl.noFuel && def.upkeep.oil ? 0 : def.domain === 'air' ? 1 : def.move ?? 1;
  }
  if (pl.noFuel) log(s, `${pl.name} is out of oil: vehicles, ships and aircraft cannot move this turn.`);

  // Economic victory: hold a large share of world GDP at the start of your own turn, several turns running.
  const share = gdpOf(s, pl.id) / worldGdp(s);
  pl.econStreak = share >= R.victory.economicShare ? pl.econStreak + 1 : 0;
  if (pl.econStreak >= R.victory.economicTurns) win(s, pl.id, `economic supremacy (${Math.round(share * 100)}% of world GDP)`);
}

function endTurn(s: WarState) {
  const n = s.players.length;
  let next = s.turn;
  for (let i = 0; i < n; i++) {
    next = (next + 1) % n;
    if (next === 0) newRound(s);
    if (s.winner) return;
    if (s.players[next].alive) break;
  }
  s.turn = next;
  startTurn(s);
}

function newRound(s: WarState) {
  s.round++;
  for (const g of GOODS) {
    const base = R.market.basePrice[g];
    s.prices[g] = round2(s.prices[g] + (base - s.prices[g]) * R.market.driftPerRound);
  }
  if (s.roundLimit > 0 && s.round > s.roundLimit) {
    const alive = s.players.filter((p) => p.alive);
    const best = alive.reduce((a, b) => (score(s, b.id) > score(s, a.id) ? b : a));
    s.round = s.roundLimit;
    win(s, best.id, `highest score after ${s.roundLimit} rounds (${score(s, best.id)})`);
  }
}

function win(s: WarState, playerId: string, reason: string) {
  if (s.winner) return;
  s.winner = playerId;
  s.winReason = reason;
  log(s, `${playerById(s, playerId)!.name} wins by ${reason}.`);
}

function checkConquest(s: WarState) {
  for (const pl of s.players) {
    if (!pl.alive) continue;
    if (!ownedProvinces(s, pl.id).length) {
      pl.alive = false;
      s.units = s.units.filter((u) => u.owner !== pl.id);
      s.deals = s.deals.filter((d) => d.from !== pl.id && d.to !== pl.id);
      log(s, `${pl.name} has been eliminated.`);
    }
  }
  const alive = s.players.filter((p) => p.alive);
  if (alive.length === 1) return win(s, alive[0].id, 'conquest (last nation standing)');
  for (const pl of alive) {
    const rivals = s.players.filter((o) => o !== pl);
    const holdsAll = rivals.every((o) => s.provinces[capitalOf(o.nation).id].owner === pl.id);
    const holdsOwn = s.provinces[capitalOf(pl.nation).id].owner === pl.id;
    if (holdsAll && holdsOwn) return win(s, pl.id, 'conquest (holds every rival capital)');
  }
}

const round2 = (n: number) => Math.round(n * 100) / 100;

// ---------- actions ----------

export function apply(state: WarState, action: Action): WarState {
  if (state.winner) fail('The war is over.');
  const s = clone(state);
  s.lastBattle = null;
  const pl = currentPlayer(s);
  switch (action.type) {
    case 'build': build(s, pl, action.province, action.building); break;
    case 'recruit': recruit(s, pl, action.province, action.unit, action.zone); break;
    case 'research': research(s, pl, action.track); break;
    case 'buy': trade(s, pl, action.good, action.qty, true); break;
    case 'sell': trade(s, pl, action.good, action.qty, false); break;
    case 'move': move(s, pl, action.units, action.to); break;
    case 'offer': offer(s, pl, action.to, action.give, action.get); break;
    case 'answer': answer(s, pl, action.deal, action.accept); break;
    case 'endTurn': endTurn(s); break;
    default: fail('Unknown action.');
  }
  return s;
}

export function canAfford(res: Stock, cost: Cost): boolean {
  return Object.entries(cost).every(([r, n]) => res[r as keyof Stock] >= (n ?? 0));
}

function pay(pl: Player, cost: Cost) {
  if (!canAfford(pl.res, cost)) fail(`Not enough resources (needs ${costText(cost)}).`);
  for (const [r, n] of Object.entries(cost)) pl.res[r as keyof Stock] -= n ?? 0;
}

export function costText(cost: Cost): string {
  return Object.entries(cost).filter(([, n]) => n).map(([r, n]) => (r === 'money' ? `$${n}B` : `${n} ${r === 'rareEarths' ? 'rare earths' : r}`)).join(', ');
}

function ownProvince(s: WarState, pl: Player, id: string): ProvinceDef {
  const p = provinceById.get(id) ?? fail(`Unknown province ${id}.`);
  if (s.provinces[id].owner !== pl.id) fail(`You do not control ${p.name}.`);
  return p;
}

function build(s: WarState, pl: Player, id: string, b: BuildingType) {
  const p = ownProvince(s, pl, id);
  const def = BUILDINGS[b] ?? fail('Unknown building.');
  if (!canPlace(p, b)) fail(`${def.name} cannot be built in ${p.name}.`);
  if (hasBuilding(s, id, b)) fail(`${p.name} already has a ${def.name}.`);
  pay(pl, def.cost);
  s.provinces[id].buildings.push(b);
  log(s, `${pl.name} builds a ${b === 'extractor' && p.deposit ? def.names![p.deposit] : def.name} in ${p.name}.`);
}

export function techAllows(pl: Player, type: UnitType): boolean {
  const need = UNITS[type].tech ?? {};
  return Object.entries(need).every(([t, lvl]) => pl.tech[t as TechTrack] >= (lvl ?? 0));
}

/** Where a unit recruited in this province appears, or a reason it cannot be recruited there. */
export function recruitCheck(s: WarState, pl: Player, id: string, type: UnitType): string | null {
  const p = provinceById.get(id);
  if (!p || s.provinces[id].owner !== pl.id) return 'You do not control this province.';
  const def = UNITS[type];
  if (!techAllows(pl, type)) return `Needs ${Object.entries(def.tech!).map(([t, l]) => `${t} tech ${l}`).join(', ')}.`;
  if (def.needs === 'city' && p.kind !== 'city') return 'Infantry is raised in cities.';
  if (def.needs !== 'city' && !hasBuilding(s, id, def.needs)) return `Needs a ${BUILDINGS[def.needs].name}.`;
  if (!canAfford(pl.res, def.cost)) return `Costs ${costText(def.cost)}.`;
  return null;
}

function recruit(s: WarState, pl: Player, id: string, type: UnitType, zone?: string) {
  const def = UNITS[type] ?? fail('Unknown unit.');
  const why = recruitCheck(s, pl, id, type);
  if (why) fail(why);
  const p = provinceById.get(id)!;
  let at = id;
  if (def.domain === 'sea') {
    at = zone ?? p.coast[0];
    if (!p.coast.includes(at)) fail(`${p.name} is not on that sea.`);
  }
  pay(pl, def.cost);
  addUnit(s, type, pl.id, at, 0);
  log(s, `${pl.name} recruits ${def.name} at ${placeName(at)}.`);
}

export const placeName = (id: string) => provinceById.get(id)?.name ?? zoneById.get(id)?.name ?? id;

export function researchCost(pl: Player, track: TechTrack): number | null {
  const lvl = pl.tech[track];
  return lvl >= R.tech.cost.length ? null : R.tech.cost[lvl];
}

function research(s: WarState, pl: Player, track: TechTrack) {
  if (!TECH_TRACKS.includes(track)) fail('Unknown technology.');
  const cost = researchCost(pl, track) ?? fail('That technology is maxed out.');
  if (pl.rp < cost) fail(`Needs ${cost} research points.`);
  pl.rp -= cost;
  pl.tech[track]++;
  log(s, `${pl.name} reaches ${R.tech.tracks[track].name} level ${pl.tech[track]}.`);
}

/** A nation is blockaded when every sea zone on its coast holds enemy warships and none of its own. */
export function blockaded(s: WarState, pl: Player): boolean {
  const zones = new Set(ownedProvinces(s, pl.id).flatMap((p) => p.coast));
  if (!zones.size) return true;
  return [...zones].every((z) => {
    const ships = unitsAt(s, z);
    return ships.some((u) => u.owner !== pl.id && UNITS[u.type].attack > 0) && !ships.some((u) => u.owner === pl.id);
  });
}

export function quote(s: WarState, good: Goods, qty: number, buy: boolean): number {
  const unit = buy ? s.prices[good] : s.prices[good] * R.market.sellSpread;
  return Math.max(1, Math.round(unit * qty));
}

function trade(s: WarState, pl: Player, good: Goods, qty: number, buy: boolean) {
  if (!GOODS.includes(good)) fail('Unknown good.');
  if (!Number.isInteger(qty) || qty < 1) fail('Trade at least 1 unit.');
  if (blockaded(s, pl)) fail('Your coasts are blockaded: no access to the world market.');
  const total = quote(s, good, qty, buy);
  const base = R.market.basePrice[good];
  if (buy) {
    if (pl.res.money < total) fail(`Costs $${total}B.`);
    pl.res.money -= total;
    pl.res[good] += qty;
    s.prices[good] = round2(Math.min(base * R.market.maxPrice, s.prices[good] * (1 + R.market.impactPerUnit * qty)));
  } else {
    if (pl.res[good] < qty) fail(`You only have ${pl.res[good]}.`);
    pl.res[good] -= qty;
    pl.res.money += total;
    s.prices[good] = round2(Math.max(base * R.market.minPrice, s.prices[good] / (1 + R.market.impactPerUnit * qty)));
  }
  log(s, `${pl.name} ${buy ? 'buys' : 'sells'} ${qty} ${good} for $${total}B.`);
}

export function dealValue(s: WarState, c: Cost): number {
  return Object.entries(c).reduce((n, [r, q]) => n + (r === 'money' ? q ?? 0 : (s.prices[r as Goods] ?? 0) * (q ?? 0)), 0);
}

function offer(s: WarState, pl: Player, to: string, give: Cost, get: Cost) {
  const other = playerById(s, to);
  if (!other || !other.alive || other === pl) fail('Pick another living nation.');
  for (const c of [give, get]) for (const [r, n] of Object.entries(c)) if (!RESOURCES.includes(r as keyof Stock) || !Number.isInteger(n) || n! < 0) fail('Bad deal terms.');
  if (!canAfford(pl.res, give)) fail('You cannot cover your side of the deal.');
  if (dealValue(s, give) + dealValue(s, get) === 0) fail('The deal is empty.');
  if (other!.bot) {
    // Bots take deals worth at least 10% more to them at market prices, if they can pay.
    const ok = canAfford(other!.res, get) && dealValue(s, give) >= dealValue(s, get) * 1.1;
    if (ok) settle(pl, other!, give, get);
    log(s, `${other!.name} ${ok ? 'accepts' : 'rejects'} ${pl.name}'s deal (${costText(give) || 'nothing'} for ${costText(get) || 'nothing'}).`);
    return;
  }
  s.deals.push({ id: s.nextDealId++, from: pl.id, to, give, get });
  log(s, `${pl.name} offers ${other!.name} ${costText(give) || 'nothing'} for ${costText(get) || 'nothing'}.`);
}

function settle(a: Player, b: Player, give: Cost, get: Cost) {
  pay(a, give);
  pay(b, get);
  for (const [r, n] of Object.entries(give)) b.res[r as keyof Stock] += n ?? 0;
  for (const [r, n] of Object.entries(get)) a.res[r as keyof Stock] += n ?? 0;
}

function answer(s: WarState, pl: Player, id: number, accept: boolean) {
  const d = s.deals.find((x) => x.id === id && x.to === pl.id) ?? fail('No such offer.');
  s.deals = s.deals.filter((x) => x !== d);
  const from = playerById(s, d.from)!;
  if (accept) {
    if (!canAfford(from.res, d.give)) fail(`${from.name} can no longer cover the deal.`);
    settle(from, pl, d.give, d.get);
  }
  log(s, `${pl.name} ${accept ? 'accepts' : 'declines'} ${from.name}'s deal.`);
}

// ---------- movement and combat ----------

export function isHostile(s: WarState, playerId: string, place: string): boolean {
  if (isSea(place)) return unitsAt(s, place).some((u) => u.owner !== playerId);
  return s.provinces[place].owner !== playerId;
}

/** Own warships present and no enemy ships: you control the sea zone. */
export function seaControl(s: WarState, playerId: string, zone: string): boolean {
  const here = unitsAt(s, zone);
  return here.some((u) => u.owner === playerId) && !here.some((u) => u.owner !== playerId);
}

export function transportCapacity(s: WarState, playerId: string, zone: string): number {
  return unitsAt(s, zone).filter((u) => u.owner === playerId).reduce((n, u) => n + (UNITS[u.type].capacity ?? 0), 0);
}

/** Air range from a base, extended around your carriers. */
export function airReach(s: WarState, u: Unit, to: string): boolean {
  const range = UNITS[u.type].range ?? 0;
  if (hopDistance(u.at, to) <= range) return true;
  return s.units.some((c) => c.owner === u.owner && c.type === 'carrier' && hopDistance(c.at, to) <= R.carrierAirRange);
}

/** Why this unit cannot go to `to` (null when it can). amphibious is set when a land unit would cross by sea. */
export function moveCheck(s: WarState, pl: Player, u: Unit, to: string): { error: string | null; amphibious?: string } {
  const def = UNITS[u.type];
  if (u.owner !== pl.id) return { error: 'Not your unit.' };
  if (u.at === to) return { error: 'Already there.' };
  if (u.movesLeft < 1) return { error: `${def.name} has no moves left.` };
  const toSea = isSea(to);
  if (def.domain === 'air') {
    if (!airReach(s, u, to)) return { error: `${placeName(to)} is out of ${def.name} range.` };
    if (!isHostile(s, pl.id, to) && toSea) return { error: 'Aircraft must be based on land.' };
    return { error: null };
  }
  if (def.domain === 'sea') {
    const from = zoneById.get(u.at)!;
    if (toSea) return from.links.includes(to) ? { error: null } : { error: 'Ships move one sea zone per step.' };
    const p = provinceById.get(to)!;
    if (!p.coast.includes(u.at)) return { error: `${p.name} is not on this sea.` };
    if (!isHostile(s, pl.id, to) || !def.bombard) return { error: 'Only destroyers can bombard an enemy coast.' };
    return { error: null };
  }
  // land
  if (toSea) return { error: 'Land units cannot enter the sea.' };
  const from = provinceById.get(u.at)!;
  const dest = provinceById.get(to)!;
  if (from.links.includes(to)) return { error: null };
  const zone = from.coast.find((z) => dest.coast.includes(z));
  if (!zone) return { error: `${dest.name} is not next to ${from.name}, and no shared sea for a landing.` };
  if (R.amphibious.requireSeaControl && !seaControl(s, pl.id, zone)) return { error: `Crossing by sea needs control of the ${placeName(zone)} (your ships there, no enemy ships).` };
  return { error: null, amphibious: zone };
}

function move(s: WarState, pl: Player, ids: number[], to: string) {
  if (!ids.length) fail('Select units to move.');
  if (!provinceById.has(to) && !zoneById.has(to)) fail('Unknown destination.');
  const units = ids.map((id) => s.units.find((u) => u.id === id) ?? fail(`Unknown unit ${id}.`));
  const crossing = new Map<string, number>();
  for (const u of units) {
    const r = moveCheck(s, pl, u, to);
    if (r.error) fail(r.error);
    if (r.amphibious) crossing.set(r.amphibious, (crossing.get(r.amphibious) ?? 0) + 1);
  }
  for (const [zone, n] of crossing) {
    const free = transportCapacity(s, pl.id, zone) - (pl.transportUsed[zone] ?? 0);
    if (n > free) fail(`Only ${Math.max(0, free)} more land units can cross the ${placeName(zone)} this turn (build Transports).`);
    pl.transportUsed[zone] = (pl.transportUsed[zone] ?? 0) + n;
  }

  if (!isHostile(s, pl.id, to)) {
    for (const u of units) {
      const def = UNITS[u.type];
      const amph = def.domain === 'land' && !provinceById.get(u.at)!.links.includes(to);
      u.at = to;
      u.movesLeft = def.domain === 'air' || amph ? 0 : u.movesLeft - 1;
    }
    log(s, `${pl.name} moves ${units.length} unit${units.length > 1 ? 's' : ''} to ${placeName(to)}.`);
    return;
  }
  battle(s, pl, units, to);
}

function rollHits(s: WarState, units: Unit[], side: 'attack' | 'defense', bombardRound: boolean): { any: number; ships: number } {
  let any = 0, ships = 0;
  for (const u of units) {
    const def = UNITS[u.type];
    const v = bombardRound && def.domain === 'sea' ? (def.bombard ?? 0) : unitStrength(s, u, side);
    if (randomInt(s, R.combat.die) < v) {
      if (def.shipsOnly) ships++;
      else any++;
    }
  }
  return { any, ships };
}

function takeHits(s: WarState, side: Unit[], hits: { any: number; ships: number }, lost: UnitType[], canHit: (u: Unit) => boolean) {
  // Casualties: cheapest unit first; ship-only hits (submarines) only find ships.
  const order = side.filter(canHit).sort((a, b) => (UNITS[a.type].cost.money ?? 0) - (UNITS[b.type].cost.money ?? 0) || a.id - b.id);
  const hit = (u: Unit) => {
    u.hp--;
    if (u.hp <= 0) {
      lost.push(u.type);
      s.units = s.units.filter((x) => x !== u);
      side.splice(side.indexOf(u), 1);
      order.splice(order.indexOf(u), 1);
    }
  };
  for (let i = 0; i < hits.ships; i++) {
    const ship = order.find((u) => UNITS[u.type].domain === 'sea');
    if (ship) hit(ship);
  }
  for (let i = 0; i < hits.any && order.length; i++) hit(order[0]);
}

function battle(s: WarState, pl: Player, units: Unit[], at: string) {
  const sea = isSea(at);
  const defenders = unitsAt(s, at).filter((u) => u.owner !== pl.id);
  const defenderId = sea ? (defenders[0]?.owner ?? NEUTRAL) : s.provinces[at].owner;
  const bombarders = sea ? [] : units.filter((u) => UNITS[u.type].domain === 'sea');
  const fighters = units.filter((u) => !bombarders.includes(u));
  const result: Battle = { at, attacker: pl.id, defender: defenderId, rounds: 0, attackerLost: [], defenderLost: [], won: false, captured: false };
  // In a land battle, ships only bombard and cannot be hit. In a sea battle, land units never fight.
  const canBeHitAtt = (u: Unit) => (sea ? true : UNITS[u.type].domain !== 'sea');

  for (const u of units) u.movesLeft = 0;
  if (!sea && bombarders.length && defenders.length) {
    const h = rollHits(s, bombarders, 'attack', true);
    takeHits(s, defenders, { any: h.any + h.ships, ships: 0 }, result.defenderLost, () => true);
  }
  while (defenders.length && fighters.length && result.rounds < R.combat.maxRounds) {
    result.rounds++;
    const a = rollHits(s, fighters, 'attack', false);
    const d = rollHits(s, defenders, 'defense', false);
    takeHits(s, defenders, a, result.defenderLost, () => true);
    takeHits(s, fighters, d, result.attackerLost, canBeHitAtt);
  }
  result.won = defenders.length === 0;
  const landSurvivors = fighters.filter((u) => UNITS[u.type].domain === 'land');
  if (result.won) {
    if (sea) {
      for (const u of fighters) if (UNITS[u.type].domain === 'sea') u.at = at;
    } else if (landSurvivors.length) {
      const prev = s.provinces[at].owner;
      s.provinces[at].owner = pl.id;
      for (const u of landSurvivors) u.at = at;
      result.captured = true;
      log(s, `${pl.name} captures ${placeName(at)}${prev === NEUTRAL ? '' : ` from ${playerById(s, prev)?.name}`}.`);
    }
  }
  s.lastBattle = result;
  if (result.captured) s.stats.captures++;
  if (result.rounds > 0 || result.defenderLost.length) {
    s.stats.battles++;
    log(s, `Battle at ${placeName(at)}: ${pl.name} ${result.won ? 'wins' : 'is held off'} after ${result.rounds} round${result.rounds === 1 ? '' : 's'}; lost ${result.attackerLost.length}, destroyed ${result.defenderLost.length}.`);
  }
  checkConquest(s);
}

// ---------- helpers for UI and bots ----------

export function legalTargets(s: WarState, unitIds: number[]): string[] {
  const pl = currentPlayer(s);
  const units = unitIds.map((id) => s.units.find((u) => u.id === id)).filter((u): u is Unit => !!u);
  if (!units.length) return [];
  const places = [...PROVINCES.map((p) => p.id), ...SEA_ZONES.map((z) => z.id)];
  return places.filter((to) => units.every((u) => !moveCheck(s, pl, u, to).error));
}

export { NATIONS };
