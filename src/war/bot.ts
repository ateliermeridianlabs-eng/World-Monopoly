// War game bot. It only calls apply(), so it plays by exactly the same rules as a person.
// Plan each turn: research, build the economy, trade surplus, recruit, fight, then move up to the front.
import { BUILDINGS, GOODS, PROVINCES, TECH_TRACKS, UNITS, isSea, provinceById, zoneById } from './data';
import {
  WarError, apply, blockaded, canAfford, canPlace, currentPlayer, income, isHostile, moveCheck, ownedProvinces,
  recruitCheck, researchCost, seaControl, transportCapacity, unitStrength, unitsAt,
} from './engine';
import type { Action, Player, Unit, UnitType, WarState } from './types';

const MAX_ACTIONS = 400;

/** Plays the current player's whole turn and returns the state after endTurn. */
export function botTurn(state: WarState): WarState {
  let s = state;
  let budget = MAX_ACTIONS;
  const tryDo = (a: Action): boolean => {
    if (budget-- <= 0) return false;
    try {
      s = apply(s, a);
      return true;
    } catch (e) {
      if (e instanceof WarError) return false;
      throw e;
    }
  };
  const me = () => currentPlayer(s);

  // 1. Research: the cheapest open track, land and industry first.
  for (const t of ['industry', 'land', 'naval', 'air', ...TECH_TRACKS] as const) {
    const c = researchCost(me(), t);
    if (c !== null && me().rp >= c) tryDo({ type: 'research', track: t });
  }

  // 2. Economy: extractors on every deposit, then a lab, then powered factories.
  const reserve = 30;
  for (const p of ownedProvinces(s, me().id)) {
    if (p.deposit && !s.provinces[p.id].buildings.includes('extractor') && me().res.money - (BUILDINGS.extractor.cost.money ?? 0) >= reserve) {
      tryDo({ type: 'build', province: p.id, building: 'extractor' });
    }
  }
  const inc = income(s, me().id);
  const factories = ownedProvinces(s, me().id).filter((p) => s.provinces[p.id].buildings.includes('factory')).length;
  if (inc.gross.gas + me().res.gas > factories + 2 && me().res.money > 90) {
    const spot = ownedProvinces(s, me().id).find((p) => p.nation === me().nation && canPlace(p, 'factory') && !s.provinces[p.id].buildings.includes('factory'));
    if (spot) tryDo({ type: 'build', province: spot.id, building: 'factory' });
  }

  // 3. Trade: keep fuel for the army, sell the rest of the surplus.
  if (!blockaded(s, me())) {
    const oilNeed = income(s, me().id).upkeep.oil * 2 + 2;
    if (me().res.oil < oilNeed && me().res.money > 40) tryDo({ type: 'buy', good: 'oil', qty: Math.min(oilNeed - me().res.oil, 8) });
    const keep: Record<string, number> = { oil: oilNeed + 4, gas: factories + 4, metals: 20, rareEarths: 6 };
    for (const g of GOODS) {
      const extra = me().res[g] - keep[g];
      if (extra >= 3) tryDo({ type: 'sell', good: g, qty: extra });
    }
    if (me().res.metals < 8 && me().res.money > 60) tryDo({ type: 'buy', good: 'metals', qty: 6 });
  }

  // 4. Recruit.
  recruitPhase(() => s, (a) => tryDo(a));

  // 5. Fight: naval battles first, then land attacks, then landings.
  navalPhase(() => s, (a) => tryDo(a));
  attackPhase(() => s, (a) => tryDo(a));

  // 6. Move idle land units one step toward the nearest hostile province.
  advancePhase(() => s, (a) => tryDo(a));

  if (!s.winner) tryDo({ type: 'endTurn' }) || (s = apply(s, { type: 'endTurn' }));
  return s;
}

function landTargets(s: WarState, pl: Player): string[] {
  const mine = ownedProvinces(s, pl.id);
  const out = new Set<string>();
  for (const p of mine) for (const l of p.links) if (isHostile(s, pl.id, l)) out.add(l);
  return [...out];
}

function recruitPhase(get: () => WarState, act: (a: Action) => boolean) {
  for (let guard = 0; guard < 30; guard++) {
    const s = get();
    const pl = currentPlayer(s);
    if (pl.res.money < 25) return;
    const inc = income(s, pl.id);
    const net = inc.gross.money - inc.upkeep.money;
    const homes = PROVINCES.filter((p) => p.nation === pl.nation);
    const done = recruitWish(s, pl).filter((t) => (UNITS[t].upkeep.money ?? 0) + 3 <= net).some((type) => homes.some((p) => recruitCheck(s, pl, p.id, type) === null && act({ type: 'recruit', province: p.id, unit: type })));
    if (!done) return;
  }
}

function recruitWish(s: WarState, pl: Player): UnitType[] {
  const mine = s.units.filter((u) => u.owner === pl.id);
  const count = (t: UnitType) => mine.filter((u) => u.type === t).length;
  const wish: UnitType[] = [];
  const noLandFront = landTargets(s, pl).length === 0;
  if (noLandFront && count('transport') < 2) wish.push('transport');
  if (count('destroyer') < Math.max(2, count('transport'))) wish.push('destroyer');
  if (pl.tech.naval >= 1 && count('submarine') < 1) wish.push('submarine');
  if (count('fighter') < 2) wish.push('fighter');
  if (pl.tech.air >= 1 && count('bomber') < 1) wish.push('bomber');
  wish.push(count('tank') <= count('artillery') ? 'tank' : 'artillery', 'infantry');
  return wish.filter((t) => canAfford(pl.res, UNITS[t].cost));
}

function power(s: WarState, units: Unit[], side: 'attack' | 'defense') {
  return units.reduce((n, u) => n + unitStrength(s, u, side) * u.hp, 0);
}

function navalPhase(get: () => WarState, act: (a: Action) => boolean) {
  const s = get();
  const pl = currentPlayer(s);
  const fleets = new Map<string, Unit[]>();
  for (const u of s.units) if (u.owner === pl.id && isSea(u.at) && u.movesLeft > 0) fleets.set(u.at, [...(fleets.get(u.at) ?? []), u]);
  for (const [zone, ships] of fleets) {
    const warships = ships.filter((u) => UNITS[u.type].attack > 0);
    for (const next of zoneById.get(zone)!.links) {
      const enemy = unitsAt(get(), next).filter((u) => u.owner !== pl.id);
      if (!enemy.length || !warships.length) continue;
      if (power(get(), warships, 'attack') > power(get(), enemy, 'defense') * 1.3) {
        act({ type: 'move', units: warships.map((u) => u.id), to: next });
        break;
      }
    }
  }
}

function attackPhase(get: () => WarState, act: (a: Action) => boolean) {
  for (let pass = 0; pass < 12; pass++) {
    const s = get();
    if (s.winner) return;
    const pl = currentPlayer(s);
    const ready = s.units.filter((u) => u.owner === pl.id && u.movesLeft > 0 && UNITS[u.type].domain === 'land');
    const air = s.units.filter((u) => u.owner === pl.id && u.movesLeft > 0 && UNITS[u.type].domain === 'air');
    // Candidate targets: any hostile province some ready land unit can legally reach.
    const options: { to: string; units: Unit[]; ratio: number }[] = [];
    const seen = new Set<string>();
    for (const u of ready) {
      const from = provinceById.get(u.at)!;
      const near = [...from.links, ...from.coast.flatMap((z) => zoneById.get(z)!.coast)];
      for (const to of near) {
        if (seen.has(to) || !isHostile(s, pl.id, to)) continue;
        seen.add(to);
        let movers = ready.filter((m) => !moveCheck(s, pl, m, to).error);
        // Leave one defender in every province that borders a hostile one.
        movers = movers.filter((m) => {
          const left = unitsAt(s, m.at).filter((x) => x.owner === pl.id && UNITS[x.type].domain === 'land' && !movers.includes(x));
          return left.length > 0 || !provinceById.get(m.at)!.capital;
        });
        // Landings are limited by transport space.
        const byZone = new Map<string, number>();
        movers = movers.filter((m) => {
          const amph = moveCheck(s, pl, m, to).amphibious;
          if (!amph) return true;
          const free = transportCapacity(s, pl.id, amph) - (pl.transportUsed[amph] ?? 0) - (byZone.get(amph) ?? 0);
          if (free <= 0) return false;
          byZone.set(amph, (byZone.get(amph) ?? 0) + 1);
          return true;
        });
        if (!movers.length) continue;
        const support = air.filter((a) => !moveCheck(s, pl, a, to).error);
        const bombard = s.units.filter((b) => b.owner === pl.id && b.type === 'destroyer' && b.movesLeft > 0 && !moveCheck(s, pl, b, to).error);
        const defenders = unitsAt(s, to).filter((x) => x.owner !== pl.id);
        const ratio = (power(s, [...movers, ...support], 'attack') + power(s, bombard, 'attack') * 0.3) / Math.max(1, power(s, defenders, 'defense'));
        options.push({ to, units: [...movers, ...support, ...bombard], ratio });
      }
    }
    options.sort((a, b) => b.ratio - a.ratio);
    const best = options[0];
    if (!best || best.ratio < 1.5) return;
    if (!act({ type: 'move', units: best.units.map((u) => u.id), to: best.to })) return;
  }
}

function advancePhase(get: () => WarState, act: (a: Action) => boolean) {
  const s = get();
  const pl = currentPlayer(s);
  const hostile = PROVINCES.filter((p) => isHostile(s, pl.id, p.id)).map((p) => p.id);
  if (!hostile.length) return;
  // Distance to the front over own land (BFS from hostile provinces).
  const dist = new Map<string, number>(hostile.map((h) => [h, 0]));
  const queue = [...hostile];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const n of provinceById.get(cur)!.links) {
      if (!dist.has(n) && s.provinces[n].owner === pl.id) {
        dist.set(n, dist.get(cur)! + 1);
        queue.push(n);
      }
    }
  }
  const idle = s.units.filter((u) => u.owner === pl.id && u.movesLeft > 0 && UNITS[u.type].domain === 'land');
  const byPlace = new Map<string, Unit[]>();
  for (const u of idle) byPlace.set(u.at, [...(byPlace.get(u.at) ?? []), u]);
  for (const [at, units] of byPlace) {
    const here = dist.get(at);
    if (here === undefined || here <= 1) continue;
    const next = provinceById.get(at)!.links.filter((n) => (dist.get(n) ?? Infinity) < here).sort()[0];
    const stay = provinceById.get(at)!.capital ? 1 : 0;
    const go = units.slice(stay);
    if (next && go.length) act({ type: 'move', units: go.map((u) => u.id), to: next });
  }
  // Ships with nothing to do gather where a landing could start: a sea zone next to hostile coast.
  const s2 = get();
  const fleet = s2.units.filter((u) => u.owner === pl.id && isSea(u.at) && u.movesLeft > 0);
  const goodZone = (z: string) => zoneById.get(z)!.coast.some((p) => isHostile(s2, pl.id, p)) && zoneById.get(z)!.coast.some((p) => s2.provinces[p].owner === pl.id);
  const atZones = [...new Set(fleet.map((u) => u.at))];
  for (const z of atZones) {
    if (goodZone(z) && seaControl(s2, pl.id, z)) continue;
    const next = zoneById.get(z)!.links.find((n) => goodZone(n) && !unitsAt(s2, n).some((u) => u.owner !== pl.id));
    const ships = fleet.filter((u) => u.at === z);
    if (next) act({ type: 'move', units: ships.map((u) => u.id), to: next });
  }
}

/** Runs bots until a human is to move or the game ends. */
export function runBots(state: WarState, maxTurns = 1000): WarState {
  let s = state;
  for (let i = 0; i < maxTurns && !s.winner && currentPlayer(s).bot; i++) s = botTurn(s);
  return s;
}
