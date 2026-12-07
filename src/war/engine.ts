// Survival civilization engine. Pure functions over WarState: no DOM, no clock, seeded RNG.
// apply(state, action) returns a new state or throws a WarError with a player-readable message.
import { randomInt } from '../engine/rng';
import {
  AGES, BUILDINGS, GOODS, NEUTRAL, PROVINCES, RESOURCES, SEA_ZONES, TECH_TRACKS, UNITS, WAR_RULES,
  hopDistance, isSea, nationById, provinceById, terrainOf, yieldOf, zoneById,
} from './data';
import type {
  Action, Battle, BuildingType, Cost, Goods, Player, PlayerSetup, ProvinceDef, Resource, Stock, TechTrack, Unit, UnitType, WarState,
} from './types';

export class WarError extends Error {}
const fail = (msg: string): never => {
  throw new WarError(msg);
};

const R = WAR_RULES;
const emptyStock = (): Stock => ({ food: 0, wood: 0, stone: 0, metals: 0, money: 0, oil: 0, gas: 0, rareEarths: 0 });
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const round2 = (n: number) => Math.round(n * 100) / 100;
const resourceAge = R.resourceAge as Record<Resource, number>;

// ---------- setup ----------

export function createWar(setup: PlayerSetup[], seed = Date.now() | 0, roundLimit = R.victory.roundLimit): WarState {
  if (setup.length < 2) fail('Pick at least 2 nations.');
  if (new Set(setup.map((s) => s.nation)).size !== setup.length) fail('Each player needs a different nation.');
  for (const s of setup) if (!nationById.has(s.nation)) fail(`Unknown nation ${s.nation}.`);

  const state: WarState = {
    version: 2,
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
      age: 0,
      res: { ...emptyStock(), ...R.start.resources },
      rp: 0,
      tech: { tools: 0, land: 0, naval: 0, air: 0 },
      starving: false,
      unpaid: false,
      noFuel: false,
      domStreak: 0,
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

  // Everyone starts with one camp in their capital; the rest of the world is wild land,
  // with tribes in the nations nobody plays.
  const playerOfNation = new Map(state.players.map((p) => [p.nation, p]));
  for (const p of PROVINCES) {
    const pl = playerOfNation.get(p.nation);
    if (pl && p.capital) {
      state.provinces[p.id] = { owner: pl.id, buildings: [...(R.start.buildings as BuildingType[])] };
      for (const t of R.start.units) addUnit(state, t as UnitType, pl.id, p.id, 0);
    } else {
      state.provinces[p.id] = { owner: NEUTRAL, buildings: [] };
      if (!pl) {
        const tribe = p.capital ? R.start.tribe.capital : p.kind === 'city' ? R.start.tribe.city : R.start.tribe.rural;
        for (const t of tribe) addUnit(state, t as UnitType, NEUTRAL, p.id, 0);
      }
    }
  }
  for (const u of state.units) if (UNITS[u.type].worker) u.job = defaultJob(provinceById.get(u.at)!, 0);
  log(state, `A new world: ${state.players.map((p) => `${p.name} (${nationById.get(p.nation)!.name})`).join(', ')} each start with a camp and a few villagers.`);
  startTurn(state);
  return state;
}

function defaultJob(p: ProvinceDef, age: number): Resource | null {
  const y = yieldOf(p);
  return (['food', 'wood', 'stone', 'metals'] as Resource[]).find((r) => (y[r] ?? 0) > 0 && resourceAge[r] <= age) ?? null;
}

const capitalOf = (nation: string): ProvinceDef => provinceById.get(nationById.get(nation)!.capital)!;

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
export const placeName = (id: string) => provinceById.get(id)?.name ?? zoneById.get(id)?.name ?? id;
export const ageName = (age: number) => AGES[age].name;
export const resourceUnlocked = (pl: Player, r: Resource) => pl.age >= resourceAge[r];

export function canPlace(p: ProvinceDef, b: BuildingType): boolean {
  const where = BUILDINGS[b].where;
  const y = yieldOf(p);
  if (where === 'city') return p.kind === 'city';
  if (where === 'coast') return p.coast.length > 0;
  if (where === 'stone') return (y.stone ?? 0) > 0;
  if (where === 'metals') return (y.metals ?? 0) > 0;
  if (where === 'fuel') return terrainOf(p) === 'oil' || terrainOf(p) === 'gas';
  return true;
}

export const buildingCount = (s: WarState, playerId: string, b: BuildingType) =>
  ownedProvinces(s, playerId).reduce((n, p) => n + s.provinces[p.id].buildings.filter((x) => x === b).length, 0);

export const population = (s: WarState, playerId: string) => s.units.filter((u) => u.owner === playerId).length;
export const popCap = (s: WarState, playerId: string) =>
  ownedProvinces(s, playerId).reduce((n, p) => n + s.provinces[p.id].buildings.reduce((m, b) => m + (BUILDINGS[b].pop ?? 0), 0), 0);

/** What one villager on this job gathers per turn here (0 if nothing). */
export function gatherRate(s: WarState, pl: Player, p: ProvinceDef, job: Resource): number {
  if (!resourceUnlocked(pl, job)) return 0;
  const base = yieldOf(p)[job] ?? 0;
  if (!base) return 0;
  const boosted = s.provinces[p.id].buildings.some((b) => BUILDINGS[b].boost?.includes(job));
  return base + (boosted ? R.buildingBoost : 0) + R.economy.toolsBonus[pl.tech.tools];
}

const unitFood = (t: UnitType) => UNITS[t].food ?? R.economy.foodPerUnit;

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
  let factories = 0;
  for (const u of s.units) {
    if (u.owner !== playerId) continue;
    upkeep.food += unitFood(u.type);
    for (const [r, n] of Object.entries(UNITS[u.type].upkeep)) upkeep[r as Resource] += n!;
    if (u.job && s.provinces[u.at]?.owner === playerId) gross[u.job] += gatherRate(s, pl, provinceById.get(u.at)!, u.job);
  }
  for (const p of ownedProvinces(s, playerId)) {
    for (const b of s.provinces[p.id].buildings) {
      const def = BUILDINGS[b];
      if (b === 'factory') factories++;
      else if (def.money) gross.money += def.money;
      if (def.research) research += def.research;
    }
  }
  const powered = Math.min(factories, Math.floor((pl.res.gas + gross.gas) / BUILDINGS.factory.gas!));
  upkeep.gas += powered * BUILDINGS.factory.gas!;
  gross.money += powered * BUILDINGS.factory.money! + (factories - powered) * BUILDINGS.factory.unpoweredMoney!;
  if (s.provinces[capitalOf(pl.nation).id].owner !== playerId) gross.money = Math.floor(gross.money * R.economy.startCapitalLostShare);
  return { gross, upkeep, research };
}

export function unitStrength(s: WarState, u: Unit, side: 'attack' | 'defense'): number {
  const def = UNITS[u.type];
  let v = side === 'attack' ? def.attack : def.defense;
  const pl = playerById(s, u.owner);
  if (pl) {
    const track: TechTrack = def.domain === 'land' ? 'land' : def.domain === 'sea' ? 'naval' : 'air';
    if (!def.worker) v += R.tech.bonus[pl.tech[track]][side];
    if (pl.unpaid || pl.starving) v -= R.combat.unpaidPenalty;
    if (pl.noFuel && def.upkeep.oil && side === 'defense') v -= R.combat.fuelDefensePenalty;
  }
  return Math.max(0, Math.min(R.combat.die, v));
}

const costSize = (t: UnitType) => Object.values(UNITS[t].cost).reduce((a, b) => a + (b ?? 0), 0);

export function score(s: WarState, playerId: string): number {
  const pl = playerById(s, playerId)!;
  const S = R.victory.score;
  const techLevels = TECH_TRACKS.reduce((n, t) => n + pl.tech[t], 0);
  const military = s.units.filter((u) => u.owner === playerId && !UNITS[u.type].worker).reduce((n, u) => n + costSize(u.type), 0);
  return ownedProvinces(s, playerId).length * S.perProvince + population(s, playerId) * S.perPop + pl.age * S.perAge
    + techLevels * S.perTechLevel + Math.floor(military / S.militaryDivisor);
}

// ---------- turn flow ----------

/** Removes units, soldiers before villagers and cheapest first, until `over` reaches 0. Returns how many left. */
function shed(s: WarState, pl: Player, over: number, perUnit: (u: Unit) => number): number {
  const mine = s.units.filter((u) => u.owner === pl.id && perUnit(u) > 0)
    .sort((a, b) => Number(!!UNITS[a.type].worker) - Number(!!UNITS[b.type].worker) || costSize(a.type) - costSize(b.type) || b.id - a.id);
  let gone = 0;
  while (over > 0 && mine.length) {
    const u = mine.shift()!;
    over -= perUnit(u);
    s.units = s.units.filter((x) => x !== u);
    gone++;
  }
  return gone;
}

function startTurn(s: WarState) {
  const pl = currentPlayer(s);
  pl.transportUsed = {};
  const inc = income(s, pl.id);
  for (const r of RESOURCES) pl.res[r] += inc.gross[r];
  pl.rp += inc.research;
  pl.starving = pl.res.food < inc.upkeep.food;
  pl.unpaid = pl.res.money < inc.upkeep.money;
  pl.noFuel = pl.res.oil < inc.upkeep.oil;
  if (pl.starving) {
    const gone = shed(s, pl, inc.upkeep.food - pl.res.food, (u) => unitFood(u.type));
    log(s, `${pl.name} runs out of food: ${gone} unit${gone === 1 ? '' : 's'} starve or leave.`);
  }
  if (pl.unpaid) {
    const gone = shed(s, pl, inc.upkeep.money - pl.res.money, (u) => UNITS[u.type].upkeep.money ?? 0);
    log(s, `${pl.name} cannot pay the army: ${gone} unit${gone === 1 ? '' : 's'} desert.`);
  }
  if (pl.noFuel) log(s, `${pl.name} is out of oil: engines stay off this turn.`);
  for (const r of RESOURCES) pl.res[r] = Math.max(0, pl.res[r] - inc.upkeep[r]);
  for (const u of s.units) {
    if (u.owner !== pl.id) continue;
    const def = UNITS[u.type];
    u.movesLeft = pl.noFuel && def.upkeep.oil ? 0 : def.domain === 'air' ? 1 : def.move ?? 1;
  }
  const share = ownedProvinces(s, pl.id).length / PROVINCES.length;
  pl.domStreak = share >= R.victory.dominationShare ? pl.domStreak + 1 : 0;
  if (pl.domStreak >= R.victory.dominationTurns) win(s, pl.id, `domination (${Math.round(share * 100)}% of the world)`);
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
  for (const g of GOODS) s.prices[g] = round2(s.prices[g] + (R.market.basePrice[g] - s.prices[g]) * R.market.driftPerRound);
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
    if (pl.alive && !ownedProvinces(s, pl.id).length) {
      pl.alive = false;
      s.units = s.units.filter((u) => u.owner !== pl.id);
      s.deals = s.deals.filter((d) => d.from !== pl.id && d.to !== pl.id);
      log(s, `${pl.name} has been wiped out.`);
    }
  }
  const alive = s.players.filter((p) => p.alive);
  if (alive.length === 1) return win(s, alive[0].id, 'conquest (last civilization standing)');
  for (const pl of alive) {
    const holdsAll = s.players.filter((o) => o !== pl).every((o) => s.provinces[capitalOf(o.nation).id].owner === pl.id);
    if (holdsAll && s.provinces[capitalOf(pl.nation).id].owner === pl.id) return win(s, pl.id, 'conquest (holds every rival capital)');
  }
}

// ---------- actions ----------

export function apply(state: WarState, action: Action): WarState {
  if (state.winner) fail('The game is over.');
  const s = clone(state);
  s.lastBattle = null;
  const pl = currentPlayer(s);
  switch (action.type) {
    case 'build': build(s, pl, action.province, action.building); break;
    case 'recruit': recruit(s, pl, action.province, action.unit, action.zone); break;
    case 'assign': assign(s, pl, action.units, action.job); break;
    case 'research': research(s, pl, action.track); break;
    case 'ageUp': ageUp(s, pl); break;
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
  return Object.entries(cost).every(([r, n]) => res[r as Resource] >= (n ?? 0));
}

function pay(pl: Player, cost: Cost) {
  if (!canAfford(pl.res, cost)) fail(`Not enough resources (needs ${costText(cost)}).`);
  for (const [r, n] of Object.entries(cost)) pl.res[r as Resource] -= n ?? 0;
}

export function costText(cost: Cost): string {
  return Object.entries(cost).filter(([, n]) => n)
    .map(([r, n]) => (r === 'money' ? `$${n}` : `${n} ${(R.resourceNames as Record<string, string>)[r].toLowerCase()}`)).join(', ');
}

export const buildingName = (b: BuildingType, p: ProvinceDef) =>
  b === 'extractor' && p.deposit && BUILDINGS.extractor.names?.[p.deposit] ? BUILDINGS.extractor.names[p.deposit] : BUILDINGS[b].name;

/** Why this building cannot go up here now (null when it can). */
export function buildCheck(s: WarState, pl: Player, id: string, b: BuildingType): string | null {
  const p = provinceById.get(id);
  const def = BUILDINGS[b];
  if (!p || !def) return 'Unknown place or building.';
  if (s.provinces[id].owner !== pl.id) return `You do not control ${p.name}.`;
  if (pl.age < def.age) return `Needs the ${ageName(def.age)}.`;
  if (!canPlace(p, b)) return `${def.name} cannot be built in ${p.name}.`;
  const have = s.provinces[id].buildings.filter((x) => x === b).length;
  if (have >= (def.max ?? 1)) return `${p.name} already has ${def.max ? `${def.max} of these` : `a ${def.name}`}.`;
  if (!unitsAt(s, id).some((u) => u.owner === pl.id && UNITS[u.type].worker)) return 'A villager must be there to build.';
  if (!canAfford(pl.res, def.cost)) return `Costs ${costText(def.cost)}.`;
  return null;
}

function build(s: WarState, pl: Player, id: string, b: BuildingType) {
  const why = buildCheck(s, pl, id, b);
  if (why) fail(why);
  const p = provinceById.get(id)!;
  pay(pl, BUILDINGS[b].cost);
  s.provinces[id].buildings.push(b);
  log(s, `${pl.name} builds a ${buildingName(b, p)} in ${p.name}.`);
}

/** Why this unit cannot be recruited here now (null when it can). */
export function recruitCheck(s: WarState, pl: Player, id: string, type: UnitType): string | null {
  const p = provinceById.get(id);
  const def = UNITS[type];
  if (!p || !def) return 'Unknown place or unit.';
  if (s.provinces[id].owner !== pl.id) return 'You do not control this province.';
  if (pl.age < def.age) return `Needs the ${ageName(def.age)}.`;
  if (!s.provinces[id].buildings.includes(def.needs)) return `Needs a ${BUILDINGS[def.needs].name}.`;
  if (population(s, pl.id) >= popCap(s, pl.id)) return 'Population limit reached: build houses.';
  if (!canAfford(pl.res, def.cost)) return `Costs ${costText(def.cost)}.`;
  return null;
}

function recruit(s: WarState, pl: Player, id: string, type: UnitType, zone?: string) {
  const why = recruitCheck(s, pl, id, type);
  if (why) fail(why);
  const def = UNITS[type];
  const p = provinceById.get(id)!;
  let at = id;
  if (def.domain === 'sea') {
    at = zone ?? p.coast[0];
    if (!p.coast.includes(at)) fail(`${p.name} is not on that sea.`);
  }
  pay(pl, def.cost);
  const u = addUnit(s, type, pl.id, at, 0);
  if (def.worker) u.job = defaultJob(p, pl.age);
  log(s, `${pl.name} trains a ${def.name} at ${placeName(at)}.`);
}

function assign(s: WarState, pl: Player, ids: number[], job: Resource) {
  if (!RESOURCES.includes(job)) fail('Unknown job.');
  if (!resourceUnlocked(pl, job)) fail(`${R.resourceNames[job]} needs the ${ageName(resourceAge[job])}.`);
  for (const id of ids) {
    const u = s.units.find((x) => x.id === id && x.owner === pl.id) ?? fail('Not your unit.');
    if (!UNITS[u.type].worker) fail('Only villagers gather.');
    const p = provinceById.get(u.at) ?? fail('Villagers gather on land.');
    if (!yieldOf(p)[job]) fail(`${p.name} has no ${R.resourceNames[job].toLowerCase()}.`);
    u.job = job;
  }
}

/** Why this tech level cannot be researched now (null when it can). */
export function researchCheck(pl: Player, track: TechTrack): string | null {
  const lvl = pl.tech[track];
  if (lvl >= R.tech.cost.length) return 'Maxed out.';
  const needAge = Math.min(R.tech.tracks[track].minAge + lvl, AGES.length - 1);
  if (pl.age < needAge) return `Next level needs the ${ageName(needAge)}.`;
  if (pl.rp < R.tech.cost[lvl]) return `Needs ${R.tech.cost[lvl]} research points.`;
  return null;
}

function research(s: WarState, pl: Player, track: TechTrack) {
  if (!TECH_TRACKS.includes(track)) fail('Unknown technology.');
  const why = researchCheck(pl, track);
  if (why) fail(why);
  pl.rp -= R.tech.cost[pl.tech[track]];
  pl.tech[track]++;
  log(s, `${pl.name} reaches ${R.tech.tracks[track].name} level ${pl.tech[track]}.`);
}

/** Why this player cannot advance to the next age now (null when it can). */
export function ageCheck(s: WarState, pl: Player): string | null {
  const next = AGES[pl.age + 1];
  if (!next) return 'Already in the last age.';
  for (const [b, n] of Object.entries(next.needs ?? {})) {
    if (buildingCount(s, pl.id, b as BuildingType) < (n ?? 0)) return `Needs ${n} ${BUILDINGS[b as BuildingType].name}${(n ?? 0) > 1 ? 's' : ''}.`;
  }
  if (!canAfford(pl.res, next.cost)) return `Costs ${costText(next.cost)}.`;
  return null;
}

function ageUp(s: WarState, pl: Player) {
  const why = ageCheck(s, pl);
  if (why) fail(why);
  pay(pl, AGES[pl.age + 1].cost);
  pl.age++;
  log(s, `${pl.name} enters the ${ageName(pl.age)}.`);
}

/** Blockaded: every sea zone on your coast holds enemy warships and none of yours. */
export function blockaded(s: WarState, pl: Player): boolean {
  const zones = new Set(ownedProvinces(s, pl.id).flatMap((p) => p.coast));
  if (!zones.size) return false;
  return [...zones].every((z) => {
    const ships = unitsAt(s, z);
    return ships.some((u) => u.owner !== pl.id && UNITS[u.type].attack > 0) && !ships.some((u) => u.owner === pl.id);
  });
}

export function marketCheck(s: WarState, pl: Player): string | null {
  if (!buildingCount(s, pl.id, 'market')) return 'Build a Market (Bronze Age) to trade with the world.';
  if (blockaded(s, pl)) return 'Your coasts are blockaded: no access to the world market.';
  return null;
}

export function quote(s: WarState, good: Goods, qty: number, buy: boolean): number {
  const unit = buy ? s.prices[good] : s.prices[good] * R.market.sellSpread;
  return Math.max(1, Math.round(unit * qty));
}

function trade(s: WarState, pl: Player, good: Goods, qty: number, buy: boolean) {
  if (!GOODS.includes(good)) fail('Unknown good.');
  if (!Number.isInteger(qty) || qty < 1) fail('Trade at least 1 unit.');
  const why = marketCheck(s, pl);
  if (why) fail(why);
  if (!resourceUnlocked(pl, good)) fail(`${R.resourceNames[good]} needs the ${ageName(resourceAge[good])}.`);
  const total = quote(s, good, qty, buy);
  const base = R.market.basePrice[good];
  if (buy) {
    if (pl.res.money < total) fail(`Costs $${total}.`);
    pl.res.money -= total;
    pl.res[good] += qty;
    s.prices[good] = round2(Math.min(base * R.market.maxPrice, s.prices[good] * (1 + R.market.impactPerUnit * qty)));
  } else {
    if (pl.res[good] < qty) fail(`You only have ${pl.res[good]}.`);
    pl.res[good] -= qty;
    pl.res.money += total;
    s.prices[good] = round2(Math.max(base * R.market.minPrice, s.prices[good] / (1 + R.market.impactPerUnit * qty)));
  }
  log(s, `${pl.name} ${buy ? 'buys' : 'sells'} ${qty} ${R.resourceNames[good].toLowerCase()} for $${total}.`);
}

export function dealValue(s: WarState, c: Cost): number {
  return Object.entries(c).reduce((n, [r, q]) => n + (r === 'money' ? q ?? 0 : (s.prices[r as Goods] ?? 0) * (q ?? 0)), 0);
}

function offer(s: WarState, pl: Player, to: string, give: Cost, get: Cost) {
  const other = playerById(s, to);
  if (!other || !other.alive || other === pl) fail('Pick another living civilization.');
  for (const c of [give, get]) for (const [r, n] of Object.entries(c)) if (!RESOURCES.includes(r as Resource) || !Number.isInteger(n) || n! < 0) fail('Bad deal terms.');
  if (!canAfford(pl.res, give)) fail('You cannot cover your side of the deal.');
  if (dealValue(s, give) + dealValue(s, get) === 0) fail('The deal is empty.');
  if (other!.bot) {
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
  for (const [r, n] of Object.entries(give)) b.res[r as Resource] += n ?? 0;
  for (const [r, n] of Object.entries(get)) a.res[r as Resource] += n ?? 0;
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

/** Hostile = not yours. Wild land and tribes count as hostile; walking into empty wild land claims it. */
export function isHostile(s: WarState, playerId: string, place: string): boolean {
  if (isSea(place)) return unitsAt(s, place).some((u) => u.owner !== playerId);
  return s.provinces[place].owner !== playerId;
}

/** Own boats present and no enemy ships: you control the sea zone. */
export function seaControl(s: WarState, playerId: string, zone: string): boolean {
  const here = unitsAt(s, zone);
  return here.some((u) => u.owner === playerId) && !here.some((u) => u.owner !== playerId);
}

export function transportCapacity(s: WarState, playerId: string, zone: string): number {
  return unitsAt(s, zone).filter((u) => u.owner === playerId).reduce((n, u) => n + (UNITS[u.type].capacity ?? 0), 0);
}

export function airReach(s: WarState, u: Unit, to: string): boolean {
  if (hopDistance(u.at, to) <= (UNITS[u.type].range ?? 0)) return true;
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
    if (!isSea(u.at)) return { error: 'Ships stay at sea.' };
    const from = zoneById.get(u.at)!;
    if (toSea) return from.links.includes(to) ? { error: null } : { error: 'Ships move one sea zone per step.' };
    const p = provinceById.get(to)!;
    if (!p.coast.includes(u.at)) return { error: `${p.name} is not on this sea.` };
    if (!isHostile(s, pl.id, to) || !def.bombard) return { error: 'Only warships with guns can bombard a coast.' };
    return { error: null };
  }
  if (toSea) return { error: 'Land units cannot enter the sea.' };
  const from = provinceById.get(u.at)!;
  const dest = provinceById.get(to)!;
  if (from.links.includes(to)) return { error: null };
  const zone = from.coast.find((z) => dest.coast.includes(z));
  if (!zone) return { error: `${dest.name} is not next to ${from.name}, and no shared sea to cross.` };
  if (R.amphibious.requireSeaControl && !seaControl(s, pl.id, zone)) return { error: `Crossing by sea needs your boats in the ${placeName(zone)} and no enemy ships there.` };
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
    if (n > free) fail(`Only ${Math.max(0, free)} more land units can cross the ${placeName(zone)} this turn (build more boats).`);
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
  const order = side.filter(canHit).sort((a, b) => costSize(a.type) - costSize(b.type) || a.id - b.id);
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
      s.stats.captures++;
      const fought = result.rounds > 0 || result.defenderLost.length > 0;
      log(s, prev === NEUTRAL
        ? `${pl.name} ${fought ? 'defeats the tribe in' : 'settles'} ${placeName(at)}.`
        : `${pl.name} captures ${placeName(at)} from ${playerById(s, prev)?.name}.`);
    }
  }
  s.lastBattle = result;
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
