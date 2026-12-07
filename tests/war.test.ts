import { describe, expect, it } from 'vitest';
import { botTurn, runBots } from '../src/war/bot';
import { AGES, NATIONS, PROVINCES, SEA_ZONES, UNITS, WAR_RULES, provinceById, yieldOf, zoneById } from '../src/war/data';
import {
  WarError, apply, blockaded, createWar, currentPlayer, gatherRate, income, legalTargets, popCap, population, quote, seaControl,
} from '../src/war/engine';
import type { Action, BuildingType, UnitType, WarState } from '../src/war/types';

const R = WAR_RULES;
const two = () => createWar([
  { name: 'Ana', nation: 'china', bot: false },
  { name: 'Ben', nation: 'usa', bot: false },
], 42);
const act = (s: WarState, a: Action) => apply(s, a);
const unitsOf = (s: WarState, owner: string, at?: string) => s.units.filter((u) => u.owner === owner && (at === undefined || u.at === at));
const place = (s: WarState, type: UnitType, owner: string, at: string, moves = 1) => {
  s.units.push({ id: s.nextUnitId++, type, owner, at, hp: UNITS[type].hp, movesLeft: moves, ...(UNITS[type].worker ? { job: null } : {}) });
  return s.units[s.units.length - 1];
};
const rich = (s: WarState, i = 0) => {
  for (const k of Object.keys(s.players[i].res)) s.players[i].res[k as keyof typeof s.players[0]['res']] = 1000;
  return s;
};
const give = (s: WarState, province: string, ...b: BuildingType[]) => s.provinces[province].buildings.push(...b);

describe('war map', () => {
  it('has 14 provinces per nation, a capital each, and two-way links', () => {
    expect(PROVINCES).toHaveLength(126);
    for (const n of NATIONS) {
      expect(PROVINCES.filter((p) => p.nation === n.id)).toHaveLength(14);
      expect(provinceById.get(n.capital)?.nation).toBe(n.id);
      expect(provinceById.get(n.capital)?.kind).toBe('city');
    }
    for (const p of PROVINCES) {
      for (const l of p.links) expect(provinceById.get(l)!.links).toContain(p.id);
      for (const z of p.coast) expect(zoneById.get(z)!.coast).toContain(p.id);
      expect(Object.keys(yieldOf(p)).length).toBeGreaterThan(0);
    }
    for (const z of SEA_ZONES) for (const l of z.links) expect(zoneById.get(l)!.links).toContain(z.id);
  });

  it('every nation has a coast and every sea zone is reachable from every other', () => {
    for (const n of NATIONS) expect(PROVINCES.some((p) => p.nation === n.id && p.coast.length)).toBe(true);
    const seen = new Set([SEA_ZONES[0].id]);
    const queue = [SEA_ZONES[0].id];
    while (queue.length) for (const n of zoneById.get(queue.shift()!)!.links) if (!seen.has(n)) seen.add(n), queue.push(n);
    expect(seen.size).toBe(SEA_ZONES.length);
  });
});

describe('start from nothing', () => {
  it('each player owns only a camp with villagers; the rest is wild land, with tribes in unplayed nations', () => {
    const s = two();
    expect(s.provinces.beijing).toEqual({ owner: 'p1', buildings: ['towncenter'] });
    expect(s.provinces.shanghai.owner).toBe('neutral');
    expect(unitsOf(s, 'p1').map((u) => u.type)).toEqual(R.start.units);
    expect(unitsOf(s, 'p1').every((u) => u.job)).toBe(true);
    expect(unitsOf(s, 'neutral', 'moscow').length).toBe(R.start.tribe.capital.length);
    expect(unitsOf(s, 'neutral', 'shanghai')).toHaveLength(0);
    expect(s.players[0].age).toBe(0);
    expect(popCap(s, 'p1')).toBe(R.buildings.towncenter.pop);
  });

  it('rejects duplicate nations and single-player games', () => {
    expect(() => createWar([{ name: 'a', nation: 'uk', bot: false }, { name: 'b', nation: 'uk', bot: false }])).toThrow(WarError);
    expect(() => createWar([{ name: 'a', nation: 'uk', bot: false }])).toThrow(WarError);
  });
});

describe('gathering, food and population', () => {
  it('villagers gather by terrain, job, buildings and tools; everyone eats', () => {
    let s = two();
    const pl = s.players[0];
    const beijing = provinceById.get('beijing')!;
    const v = unitsOf(s, 'p1');
    s = act(s, { type: 'assign', units: v.map((u) => u.id), job: 'wood' });
    expect(income(s, 'p1').gross.wood).toBe(v.length * (yieldOf(beijing).wood ?? 0));
    expect(income(s, 'p1').upkeep.food).toBe(v.length * R.economy.foodPerUnit);
    expect(() => act(s, { type: 'assign', units: [v[0].id], job: 'metals' })).toThrow(/Bronze/);
    rich(s);
    s = act(s, { type: 'build', province: 'beijing', building: 'lumbercamp' });
    expect(gatherRate(s, s.players[0], beijing, 'wood')).toBe((yieldOf(beijing).wood ?? 0) + R.buildingBoost);
    s.players[0].tech.tools = 1;
    expect(gatherRate(s, s.players[0], beijing, 'wood')).toBe((yieldOf(beijing).wood ?? 0) + R.buildingBoost + R.economy.toolsBonus[1]);
    void pl;
  });

  it('buildings need a villager on site, the right place and age, and resources', () => {
    let s = rich(two());
    const empty = PROVINCES.find((p) => p.nation === 'china' && p.id !== 'beijing' && p.kind === 'city')!;
    s.provinces[empty.id].owner = 'p1';
    expect(() => act(s, { type: 'build', province: empty.id, building: 'house' })).toThrow(/villager/);
    expect(() => act(s, { type: 'build', province: 'beijing', building: 'barracks' })).toThrow(/Bronze/);
    expect(() => act(s, { type: 'build', province: 'beijing', building: 'mine' })).toThrow(/Bronze|cannot/);
    s = act(s, { type: 'build', province: 'beijing', building: 'house' });
    s = act(s, { type: 'build', province: 'beijing', building: 'house' });
    s = act(s, { type: 'build', province: 'beijing', building: 'house' });
    expect(() => act(s, { type: 'build', province: 'beijing', building: 'house' })).toThrow(/already has/);
    expect(popCap(s, 'p1')).toBe(R.buildings.towncenter.pop + 3 * R.buildings.house.pop);
  });

  it('training stops at the population limit', () => {
    let s = rich(two());
    while (population(s, 'p1') < popCap(s, 'p1')) s = act(s, { type: 'recruit', province: 'beijing', unit: 'villager' });
    expect(() => act(s, { type: 'recruit', province: 'beijing', unit: 'villager' })).toThrow(/Population/);
  });

  it('without food, units starve, soldiers before villagers', () => {
    let s = two();
    for (let i = 0; i < 6; i++) place(s, 'clubman', 'p2', 'washington-dc', 0);
    s.players[1].res.food = 4; // 10 mouths, deficit 6 = the clubmen
    s.units.filter((u) => u.owner === 'p2' && u.type === 'villager').forEach((u) => (u.job = 'wood'));
    s = act(s, { type: 'endTurn' });
    expect(currentPlayer(s).starving).toBe(true);
    expect(unitsOf(s, 'p2', 'washington-dc').filter((u) => u.type === 'clubman').length).toBeLessThan(6);
    expect(unitsOf(s, 'p2').filter((u) => u.type === 'villager')).toHaveLength(R.start.units.length);
    expect(s.log.some((l) => l.includes('starve'))).toBe(true);
  });
});

describe('ages and research', () => {
  it('advancing needs the listed buildings and resources, and unlocks units and buildings', () => {
    let s = rich(two());
    expect(() => act(s, { type: 'ageUp' })).toThrow(/House/);
    give(s, 'beijing', 'house', 'house');
    s = act(s, { type: 'ageUp' });
    expect(s.players[0].age).toBe(1);
    expect(s.players[0].res.food).toBe(1000 - (AGES[1].cost.food ?? 0));
    s = act(s, { type: 'build', province: 'beijing', building: 'barracks' });
    s = act(s, { type: 'recruit', province: 'beijing', unit: 'spearman' });
    expect(s.units.at(-1)).toMatchObject({ type: 'spearman', movesLeft: 0 });
    expect(() => act(s, { type: 'recruit', province: 'beijing', unit: 'swordsman' })).toThrow(/Iron/);
  });

  it('research levels are gated by age', () => {
    let s = two();
    s.players[0].rp = 100;
    s = act(s, { type: 'research', track: 'tools' });
    expect(s.players[0].tech.tools).toBe(1);
    expect(() => act(s, { type: 'research', track: 'tools' })).toThrow(/Bronze/);
    expect(() => act(s, { type: 'research', track: 'land' })).toThrow(/Bronze/);
    expect(() => act(s, { type: 'research', track: 'air' })).toThrow(/Modern/);
  });
});

describe('market and deals', () => {
  it('needs a market; buying raises the price, selling lowers it, prices drift back', () => {
    let s = rich(two());
    expect(() => act(s, { type: 'buy', good: 'wood', qty: 5 })).toThrow(/Market/);
    s.players[0].age = 1;
    give(s, 'beijing', 'market');
    const p0 = s.prices.wood;
    s = act(s, { type: 'buy', good: 'wood', qty: 20 });
    expect(s.prices.wood).toBeGreaterThan(p0);
    const high = s.prices.wood;
    s = act(s, { type: 'endTurn' });
    s = act(s, { type: 'endTurn' });
    expect(s.prices.wood).toBeLessThan(high);
    expect(quote(s, 'stone', 10, false)).toBeLessThan(quote(s, 'stone', 10, true));
    expect(() => act(s, { type: 'buy', good: 'oil', qty: 1 })).toThrow(/Industrial/);
  });

  it('a blockade cuts a coast off from the market', () => {
    const s = rich(two());
    s.players[0].age = 1;
    give(s, 'beijing', 'market');
    for (const z of provinceById.get('beijing')!.coast) place(s, 'galley', 'p2', z);
    expect(blockaded(s, s.players[0])).toBe(true);
    expect(() => act(s, { type: 'buy', good: 'wood', qty: 5 })).toThrow(/blockaded/);
  });

  it('bots take deals worth 10% more to them; people answer on their turn', () => {
    let s = createWar([{ name: 'Ana', nation: 'china', bot: false }, { name: 'Bot', nation: 'russia', bot: true }], 1);
    s.players[0].res.money = 100;
    const wood = s.players[1].res.wood;
    s = act(s, { type: 'offer', to: 'p2', give: { money: 30 }, get: { wood: 10 } });
    expect(s.players[1].res.wood).toBe(wood - 10);
    expect(act(s, { type: 'offer', to: 'p2', give: { money: 1 }, get: { wood: 20 } }).players[1].res.wood).toBe(wood - 10);

    let h = two();
    h = act(h, { type: 'offer', to: 'p2', give: { food: 10 }, get: { wood: 5 } });
    expect(h.deals).toHaveLength(1);
    h = act(h, { type: 'endTurn' });
    const f = h.players[1].res.food;
    h = act(h, { type: 'answer', deal: h.deals[0].id, accept: true });
    expect(h.players[1].res.food).toBe(f + 10);
  });
});

describe('expansion and war', () => {
  it('walking into empty wild land claims it; a tribe has to be beaten', () => {
    let s = two();
    const next = provinceById.get('beijing')!.links[0];
    const v = unitsOf(s, 'p1')[0];
    s = act(s, { type: 'move', units: [v.id], to: next });
    expect(s.provinces[next].owner).toBe('p1');
    expect(s.log.some((l) => l.includes('settles'))).toBe(true);

    let t = two();
    const border = provinceById.get('wifi-china')!;
    const target = border.links.find((l) => provinceById.get(l)!.nation === 'russia')!;
    t.provinces[border.id].owner = 'p1';
    place(t, 'clubman', 'neutral', target, 0);
    const army = Array.from({ length: 8 }, () => place(t, 'swordsman', 'p1', border.id));
    const a = act(t, { type: 'move', units: army.map((u) => u.id), to: target });
    const b = act(t, { type: 'move', units: army.map((u) => u.id), to: target });
    expect(a.lastBattle).toEqual(b.lastBattle); // seeded: deterministic
    expect(a.lastBattle?.won).toBe(true);
    expect(a.provinces[target].owner).toBe('p1');
  });

  it('crossing the sea needs your boats in the zone and room on them', () => {
    let s = two();
    const from = provinceById.get('shanghai')!;
    s.provinces.shanghai.owner = 'p1';
    const zone = from.coast[0];
    const dest = zoneById.get(zone)!.coast.find((p) => provinceById.get(p)!.nation !== 'china' && !from.links.includes(p))!;
    s.units = s.units.filter((u) => u.at !== zone && u.at !== dest);
    const inf = [place(s, 'clubman', 'p1', from.id), place(s, 'clubman', 'p1', from.id), place(s, 'clubman', 'p1', from.id)];
    expect(() => act(s, { type: 'move', units: [inf[0].id], to: dest })).toThrow(/boats/);
    place(s, 'raft', 'p1', zone);
    expect(seaControl(s, 'p1', zone)).toBe(true);
    expect(() => act(s, { type: 'move', units: inf.map((u) => u.id), to: dest })).toThrow(/more boats/);
    s = act(s, { type: 'move', units: [inf[0].id, inf[1].id], to: dest });
    expect(s.provinces[dest].owner).toBe('p1');
  });

  it('aircraft have a range; ships fight at sea', () => {
    let s = two();
    const f = place(s, 'fighter', 'p1', 'beijing');
    expect(() => act(s, { type: 'move', units: [f.id], to: 'new-york' })).toThrow(/range/);
    expect(legalTargets(s, [f.id])).not.toContain('new-york');
    const zone = provinceById.get('beijing')!.coast[0];
    const fleet = Array.from({ length: 4 }, () => place(s, 'frigate', 'p1', zoneById.get(zone)!.links[0], 2));
    place(s, 'raft', 'p2', zone);
    s = act(s, { type: 'move', units: fleet.map((u) => u.id), to: zone });
    expect(s.lastBattle?.won).toBe(true);
    expect(unitsOf(s, 'p1', zone).length).toBeGreaterThan(0);
  });
});

describe('victory', () => {
  it('taking the last rival capital wins by conquest', () => {
    let s = two();
    s.units = s.units.filter((u) => u.at !== 'washington-dc');
    const near = provinceById.get('washington-dc')!.links[0];
    s.provinces[near].owner = 'p1';
    const club = place(s, 'clubman', 'p1', near);
    s = act(s, { type: 'move', units: [club.id], to: 'washington-dc' });
    expect(s.winner).toBe('p1');
    expect(s.winReason).toMatch(/conquest/);
    expect(() => act(s, { type: 'endTurn' })).toThrow(/over/);
  });

  it('the round limit ends the game on score', () => {
    let s = createWar([{ name: 'a', nation: 'uk', bot: false }, { name: 'b', nation: 'japan', bot: false }], 3, 2);
    for (let i = 0; i < 4 && !s.winner; i++) s = act(s, { type: 'endTurn' });
    expect(s.winner).not.toBeNull();
    expect(s.winReason).toMatch(/score/);
  });
});

describe('bots', () => {
  it('grow from a camp, advance ages, and play seeded games to a result', () => {
    let s = createWar(NATIONS.slice(0, 4).map((n) => ({ name: n.name, nation: n.id, bot: true })), 7, 60);
    s = runBots(s, 400);
    expect(s.winner).not.toBeNull();
    expect(JSON.parse(JSON.stringify(s))).toEqual(s);
    expect(Math.max(...s.players.map((p) => p.age))).toBeGreaterThanOrEqual(1);
    expect(s.stats.captures).toBeGreaterThan(10);
  }, 30000);

  it('a bot turn hands control to the next player', () => {
    const s = createWar([{ name: 'Bot', nation: 'germany', bot: true }, { name: 'Me', nation: 'uk', bot: false }], 9);
    expect(currentPlayer(botTurn(s)).id).toBe('p2');
  });
});
