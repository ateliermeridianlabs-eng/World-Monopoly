// Survival civilization bot. It only calls apply(), so it plays by exactly the same rules as a person.
// Each turn: age up, research, set villager jobs, build, train, claim wild land, fight, march to the front.
import { AGES, GOODS, PROVINCES, TECH_TRACKS, UNITS, UNIT_TYPES, isSea, provinceById, yieldOf, zoneById } from './data';
import {
  WarError, ageCheck, apply, buildCheck, buildingCount, canAfford, currentPlayer, gatherRate, income, isHostile, marketCheck,
  moveCheck, ownedProvinces, popCap, population, recruitCheck, researchCheck, resourceUnlocked, seaControl, transportCapacity,
  unitStrength, unitsAt,
} from './engine';
import type { Action, BuildingType, Goods, Player, Resource, Unit, UnitType, WarState } from './types';

const MAX_ACTIONS = 500;

export function botTurn(state: WarState): WarState {
  let s = state;
  let budget = MAX_ACTIONS;
  const get = () => s;
  const act = (a: Action): boolean => {
    if (budget-- <= 0 || s.winner) return false;
    try {
      s = apply(s, a);
      return true;
    } catch (e) {
      if (e instanceof WarError) return false;
      throw e;
    }
  };

  if (!ageCheck(s, currentPlayer(s))) act({ type: 'ageUp' });
  for (const t of ['tools', 'land', 'naval', 'air', ...TECH_TRACKS] as const) if (!researchCheck(currentPlayer(s), t)) act({ type: 'research', track: t });
  assignJobs(get, act);
  buildPhase(get, act);
  tradePhase(get, act);
  trainPhase(get, act);
  navalPhase(get, act);
  attackPhase(get, act);
  advancePhase(get, act);
  assignJobs(get, act);
  if (!s.winner) act({ type: 'endTurn' }) || (s = apply(s, { type: 'endTurn' }));
  return s;
}

export function runBots(state: WarState, maxTurns = 1000): WarState {
  let s = state;
  for (let i = 0; i < maxTurns && !s.winner && currentPlayer(s).bot; i++) s = botTurn(s);
  return s;
}

const mine = (s: WarState, pl: Player) => s.units.filter((u) => u.owner === pl.id);
const villagers = (s: WarState, pl: Player) => mine(s, pl).filter((u) => UNITS[u.type].worker);
const soldiers = (s: WarState, pl: Player) => mine(s, pl).filter((u) => !UNITS[u.type].worker && UNITS[u.type].domain === 'land');

/** Share of villagers the bot wants on each job, by age. */
function jobShares(pl: Player): Partial<Record<Resource, number>> {
  if (pl.age === 0) return { food: 0.5, wood: 0.35, stone: 0.15 };
  if (pl.age === 1) return { food: 0.4, wood: 0.3, stone: 0.15, metals: 0.15 };
  if (pl.age === 2) return { food: 0.35, wood: 0.25, stone: 0.15, metals: 0.25 };
  return { food: 0.3, wood: 0.15, stone: 0.1, metals: 0.25, oil: 0.1, gas: 0.05, rareEarths: 0.05 };
}

function assignJobs(get: () => WarState, act: (a: Action) => boolean) {
  const s = get();
  const pl = currentPlayer(s);
  const vs = villagers(s, pl).filter((u) => !isSea(u.at) && s.provinces[u.at].owner === pl.id);
  if (!vs.length) return;
  const want = new Map<Resource, number>(Object.entries(jobShares(pl)).map(([r, f]) => [r as Resource, Math.round(f! * vs.length)]));
  // Never let food income fall below upkeep.
  const inc = income(s, pl.id);
  const foodGap = inc.upkeep.food + 2 - inc.gross.food;
  if (foodGap > 0) want.set('food', (want.get('food') ?? 0) + Math.ceil(foodGap / 2));
  const plan = new Map<number, Resource>();
  const options = (u: Unit) => (Object.keys(yieldOf(provinceById.get(u.at)!)) as Resource[]).filter((r) => resourceUnlocked(pl, r));
  // Villagers with the fewest choices pick first.
  for (const u of [...vs].sort((a, b) => options(a).length - options(b).length || a.id - b.id)) {
    const opts = options(u);
    if (!opts.length) continue;
    const p = provinceById.get(u.at)!;
    const best = opts.sort((a, b) => (want.get(b) ?? 0) - (want.get(a) ?? 0) || gatherRate(s, pl, p, b) - gatherRate(s, pl, p, a))[0];
    plan.set(u.id, best);
    want.set(best, (want.get(best) ?? 0) - 1);
  }
  const byJob = new Map<Resource, number[]>();
  for (const [id, job] of plan) if (s.units.find((u) => u.id === id)!.job !== job) byJob.set(job, [...(byJob.get(job) ?? []), id]);
  for (const [job, ids] of byJob) act({ type: 'assign', units: ids, job });
}

function landFront(s: WarState, pl: Player): string[] {
  const out = new Set<string>();
  for (const p of ownedProvinces(s, pl.id)) for (const l of p.links) if (isHostile(s, pl.id, l)) out.add(l);
  return [...out];
}

function buildPhase(get: () => WarState, act: (a: Action) => boolean) {
  const me = () => currentPlayer(get());
  const tryBuild = (b: BuildingType, prefer?: (id: string) => number) => {
    const s = get();
    const pl = currentPlayer(s);
    const spots = ownedProvinces(s, pl.id).filter((p) => !buildCheck(s, pl, p.id, b))
      .sort((a, c) => (prefer ? prefer(c.id) - prefer(a.id) : 0) || Number(c.capital) - Number(a.capital));
    return spots.length > 0 && act({ type: 'build', province: spots[0].id, building: b });
  };
  const on = (id: string, job: Resource) => unitsAt(get(), id).filter((u) => u.owner === me().id && u.job === job).length;
  const count = (b: BuildingType) => buildingCount(get(), me().id, b);

  for (let i = 0; i < 3 && popCap(get(), me().id) - population(get(), me().id) <= 2; i++) if (!tryBuild('house')) break;
  const next = AGES[me().age + 1];
  for (const [b, n] of Object.entries(next?.needs ?? {})) if (count(b as BuildingType) < (n ?? 0)) tryBuild(b as BuildingType);
  tryBuild('farm', (id) => on(id, 'food'));
  tryBuild('lumbercamp', (id) => on(id, 'wood'));
  if (me().age >= 1) {
    tryBuild('mine', (id) => on(id, 'metals') + on(id, 'stone'));
    if (!count('barracks')) tryBuild('barracks');
    if (!count('market')) tryBuild('market');
  }
  tryBuild('quarry', (id) => on(id, 'stone'));
  if (!count('dock') && landFront(get(), me()).length === 0) tryBuild('dock');
  if (me().age >= 2 && count('library') < 2) tryBuild('library');
  if (me().age >= 3) {
    tryBuild('extractor');
    if (count('factory') < 3) tryBuild('factory');
  }
  if (me().age >= 4 && !count('airbase')) tryBuild('airbase');
  if (me().res.wood > 150 && me().res.stone > 80 && count('towncenter') < 1 + Math.floor(ownedProvinces(get(), me().id).length / 6)) tryBuild('towncenter');
}

function tradePhase(get: () => WarState, act: (a: Action) => boolean) {
  const pl = currentPlayer(get());
  if (marketCheck(get(), pl)) return;
  const keep: Record<string, number> = { food: 80, wood: 120, stone: 80, metals: 80, oil: 20, gas: 10, rareEarths: 6 };
  for (const g of GOODS) {
    if (!resourceUnlocked(pl, g)) continue;
    const extra = currentPlayer(get()).res[g] - keep[g] * (1 + pl.age * 0.5);
    if (extra >= 10) act({ type: 'sell', good: g, qty: Math.floor(extra / 2) });
  }
  // Buy what the next age, or the army's fuel, is short of.
  const next = AGES[pl.age + 1];
  for (const [r, n] of Object.entries(next?.cost ?? {})) {
    if (r === 'money' || !resourceUnlocked(pl, r as Resource)) continue;
    const short = (n ?? 0) - currentPlayer(get()).res[r as Resource];
    if (short > 0) act({ type: 'buy', good: r as Goods, qty: Math.min(short, 60) });
  }
  const oilNeed = income(get(), pl.id).upkeep.oil * 2;
  const oil = currentPlayer(get()).res.oil;
  if (pl.age >= 3 && oil < oilNeed) act({ type: 'buy', good: 'oil', qty: Math.max(1, oilNeed - oil) });
}

/** The best unit of this domain the player could train somewhere right now. */
function bestUnit(s: WarState, pl: Player, domain: 'land' | 'sea', value: (t: UnitType) => number): { type: UnitType; at: string } | null {
  let best: { type: UnitType; at: string; v: number } | null = null;
  for (const t of UNIT_TYPES) {
    const d = UNITS[t];
    if (d.domain !== domain || d.worker || pl.age < d.age || !canAfford(pl.res, d.cost)) continue;
    const at = ownedProvinces(s, pl.id).find((p) => !recruitCheck(s, pl, p.id, t));
    if (!at) continue;
    const v = value(t);
    if (!best || v > best.v) best = { type: t, at: at.id, v };
  }
  return best;
}

function trainPhase(get: () => WarState, act: (a: Action) => boolean) {
  for (let guard = 0; guard < 25; guard++) {
    const s = get();
    const pl = currentPlayer(s);
    if (population(s, pl.id) >= popCap(s, pl.id)) return;
    const inc = income(s, pl.id);
    const foodNet = inc.gross.food - inc.upkeep.food;
    const vCount = villagers(s, pl).length;
    if (vCount < Math.min(40, 5 + ownedProvinces(s, pl.id).length * 2) && foodNet >= 0 && pl.res.food >= 20) {
      const tc = ownedProvinces(s, pl.id).find((p) => !recruitCheck(s, pl, p.id, 'villager'));
      if (tc && act({ type: 'recruit', province: tc.id, unit: 'villager' })) continue;
    }
    const army = soldiers(s, pl).length;
    const ships = mine(s, pl).filter((u) => UNITS[u.type].domain === 'sea');
    if (landFront(s, pl).length === 0 && ships.reduce((n, u) => n + (UNITS[u.type].capacity ?? 0), 0) < 4) {
      const b = bestUnit(s, pl, 'sea', (t) => (UNITS[t].capacity ?? 0) * 2 + UNITS[t].attack);
      if (b && act({ type: 'recruit', province: b.at, unit: b.type })) continue;
    }
    if (army < Math.max(3, Math.floor(vCount * 0.8)) && foodNet > 1) {
      const b = bestUnit(s, pl, 'land', (t) => UNITS[t].attack + UNITS[t].defense);
      if (b && act({ type: 'recruit', province: b.at, unit: b.type })) continue;
    }
    if (pl.age >= 1 && ships.filter((u) => UNITS[u.type].attack > 0).length < Math.floor(army / 4)) {
      const b = bestUnit(s, pl, 'sea', (t) => UNITS[t].attack + UNITS[t].defense);
      if (b && act({ type: 'recruit', province: b.at, unit: b.type })) continue;
    }
    return;
  }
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
  for (let pass = 0; pass < 20; pass++) {
    const s = get();
    if (s.winner) return;
    const pl = currentPlayer(s);
    const ready = soldiers(s, pl).filter((u) => u.movesLeft > 0);
    const air = mine(s, pl).filter((u) => u.movesLeft > 0 && UNITS[u.type].domain === 'air');
    const options: { to: string; units: Unit[]; ratio: number }[] = [];
    const seen = new Set<string>();
    for (const u of ready) {
      const from = provinceById.get(u.at)!;
      for (const to of [...from.links, ...from.coast.flatMap((z) => zoneById.get(z)!.coast)]) {
        if (seen.has(to) || !isHostile(s, pl.id, to)) continue;
        seen.add(to);
        const defenders = unitsAt(s, to).filter((x) => x.owner !== pl.id);
        let movers = ready.filter((m) => !moveCheck(s, pl, m, to).error);
        const byZone = new Map<string, number>();
        movers = movers.filter((m) => {
          const amph = moveCheck(s, pl, m, to).amphibious;
          if (!amph) return true;
          const free = transportCapacity(s, pl.id, amph) - (pl.transportUsed[amph] ?? 0) - (byZone.get(amph) ?? 0);
          if (free <= 0) return false;
          byZone.set(amph, (byZone.get(amph) ?? 0) + 1);
          return true;
        });
        if (!defenders.length) movers = movers.slice(0, 1); // empty wild land: one unit claims it
        if (!movers.length) continue;
        const support = defenders.length ? air.filter((a) => !moveCheck(s, pl, a, to).error) : [];
        const bombard = defenders.length ? mine(s, pl).filter((b) => UNITS[b.type].bombard && b.movesLeft > 0 && !moveCheck(s, pl, b, to).error) : [];
        const ratio = defenders.length
          ? (power(s, [...movers, ...support], 'attack') + power(s, bombard, 'attack') * 0.3) / Math.max(1, power(s, defenders, 'defense'))
          : 10 + (provinceById.get(to)!.kind === 'city' ? 1 : 0);
        options.push({ to, units: [...movers, ...support, ...bombard], ratio });
      }
    }
    options.sort((a, b) => b.ratio - a.ratio);
    const best = options[0];
    if (!best || best.ratio < 1.6) break;
    if (!act({ type: 'move', units: best.units.map((u) => u.id), to: best.to })) break;
  }
  // Villagers claim empty wild land next door when no soldier did, keeping at least two at home.
  const pl = currentPlayer(get());
  for (const v of villagers(get(), pl)) {
    const cur = get();
    if (v.movesLeft < 1 || isSea(v.at) || unitsAt(cur, v.at).filter((u) => u.owner === pl.id && UNITS[u.type].worker).length < 3) continue;
    const empty = provinceById.get(v.at)!.links.find((l) => cur.provinces[l].owner !== pl.id && !unitsAt(cur, l).length);
    if (empty) act({ type: 'move', units: [v.id], to: empty });
  }
}

function advancePhase(get: () => WarState, act: (a: Action) => boolean) {
  const s = get();
  const pl = currentPlayer(s);
  const hostile = PROVINCES.filter((p) => isHostile(s, pl.id, p.id)).map((p) => p.id);
  if (!hostile.length) return;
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
  const byPlace = new Map<string, Unit[]>();
  for (const u of soldiers(s, pl).filter((x) => x.movesLeft > 0)) byPlace.set(u.at, [...(byPlace.get(u.at) ?? []), u]);
  for (const [at, units] of byPlace) {
    const here = dist.get(at);
    if (here === undefined || here <= 1) continue;
    const next = provinceById.get(at)!.links.filter((n) => (dist.get(n) ?? Infinity) < here).sort()[0];
    const go = units.slice(provinceById.get(at)!.capital ? 1 : 0);
    if (next && go.length) act({ type: 'move', units: go.map((u) => u.id), to: next });
  }
  // Villagers spread out, toward owned provinces that offer a resource nobody is gathering yet.
  const gathered = new Set(villagers(get(), pl).map((u) => u.job));
  const missing = (Object.keys(jobShares(pl)) as Resource[]).filter((r) => !gathered.has(r));
  const workersAt = (id: string) => unitsAt(get(), id).filter((u) => u.owner === pl.id && UNITS[u.type].worker);
  const stepToward = (from: string, goal: (id: string) => boolean): string | undefined => {
    const prev = new Map<string, string>([[from, '']]);
    const q = [from];
    while (q.length) {
      const cur = q.shift()!;
      if (cur !== from && goal(cur)) {
        let step = cur;
        while (prev.get(step) !== from) step = prev.get(step)!;
        return step;
      }
      for (const n of provinceById.get(cur)!.links) if (!prev.has(n) && get().provinces[n].owner === pl.id) prev.set(n, cur), q.push(n);
    }
    return undefined;
  };
  for (const p of ownedProvinces(get(), pl.id)) {
    const here = workersAt(p.id).filter((u) => u.movesLeft > 0);
    if (here.length <= 2) continue;
    const offers = (id: string) => missing.some((r) => (yieldOf(provinceById.get(id)!)[r] ?? 0) > 0);
    const step = (missing.length && !offers(p.id) ? stepToward(p.id, offers) : undefined)
      ?? (here.length > 4 ? p.links.find((l) => get().provinces[l].owner === pl.id && !workersAt(l).length) : undefined);
    if (step) act({ type: 'move', units: [here[here.length - 1].id], to: step });
  }
  // Boats gather where a landing could start: a sea zone between own coast and hostile coast.
  const s2 = get();
  const fleet = s2.units.filter((u) => u.owner === pl.id && isSea(u.at) && u.movesLeft > 0);
  const goodZone = (z: string) => zoneById.get(z)!.coast.some((p) => isHostile(s2, pl.id, p)) && zoneById.get(z)!.coast.some((p) => s2.provinces[p].owner === pl.id);
  for (const z of [...new Set(fleet.map((u) => u.at))]) {
    if (goodZone(z) && seaControl(s2, pl.id, z)) continue;
    const next = zoneById.get(z)!.links.find((n) => goodZone(n) && !unitsAt(s2, n).some((u) => u.owner !== pl.id));
    if (next) act({ type: 'move', units: fleet.filter((u) => u.at === z).map((u) => u.id), to: next });
  }
}
