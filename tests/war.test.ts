import { describe, expect, it } from 'vitest';
import { botTurn, runBots } from '../src/war/bot';
import { NATIONS, PROVINCES, SEA_ZONES, UNITS, WAR_RULES, provinceById, zoneById } from '../src/war/data';
import {
  WarError, apply, blockaded, createWar, currentPlayer, income, legalTargets, provinceGdp, quote, seaControl,
} from '../src/war/engine';
import type { Action, UnitType, WarState } from '../src/war/types';

const R = WAR_RULES;
const two = () => createWar([
  { name: 'Ana', nation: 'china', bot: false },
  { name: 'Ben', nation: 'usa', bot: false },
], 42);
const act = (s: WarState, a: Action) => apply(s, a);
const unitsOf = (s: WarState, owner: string, at?: string) => s.units.filter((u) => u.owner === owner && (at === undefined || u.at === at));
const place = (s: WarState, type: UnitType, owner: string, at: string, moves = 1) => {
  s.units.push({ id: s.nextUnitId++, type, owner, at, hp: UNITS[type].hp, movesLeft: moves });
  return s.units[s.units.length - 1];
};

describe('war map', () => {
  it('has 14 provinces per nation, a capital each, and two-way links', () => {
    expect(PROVINCES).toHaveLength(126);
    for (const n of NATIONS) {
      expect(PROVINCES.filter((p) => p.nation === n.id)).toHaveLength(14);
      expect(provinceById.get(n.capital)?.nation).toBe(n.id);
    }
    for (const p of PROVINCES) {
      for (const l of p.links) expect(provinceById.get(l)!.links).toContain(p.id);
      for (const z of p.coast) expect(zoneById.get(z)!.coast).toContain(p.id);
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

describe('setup', () => {
  it('gives each player its nation, the capital buildings and a starting force; other nations are neutral garrisons', () => {
    const s = two();
    expect(s.provinces.beijing).toEqual({ owner: 'p1', buildings: expect.arrayContaining(['factory', 'airbase', 'lab']) });
    expect(s.provinces.moscow.owner).toBe('neutral');
    expect(unitsOf(s, 'p1', 'beijing').map((u) => u.type).sort()).toEqual([...R.start.capitalUnits].sort());
    expect(unitsOf(s, 'neutral', 'moscow').length).toBe(R.start.neutral.capital.length);
    expect(unitsOf(s, 'p2').some((u) => u.type === 'destroyer' && zoneById.has(u.at))).toBe(true);
  });

  it('rejects duplicate nations and single-player games', () => {
    expect(() => createWar([{ name: 'a', nation: 'uk', bot: false }, { name: 'b', nation: 'uk', bot: false }])).toThrow(WarError);
    expect(() => createWar([{ name: 'a', nation: 'uk', bot: false }])).toThrow(WarError);
  });
});

describe('economy', () => {
  it('city GDP follows land value; occupied provinces pay half', () => {
    const s = two();
    const ny = provinceById.get('new-york')!;
    expect(provinceGdp(s, ny)).toBe(R.economy.cityGdp.base + Math.round(600 / R.economy.cityGdp.perPrice));
    s.provinces['new-york'].owner = 'p1';
    expect(provinceGdp(s, ny)).toBe(Math.round((R.economy.cityGdp.base + Math.round(600 / R.economy.cityGdp.perPrice)) * R.economy.occupiedShare));
  });

  it('extractors add output on deposits; factories burn gas', () => {
    let s = two();
    const deposit = PROVINCES.find((p) => p.nation === 'china' && p.deposit === 'rareEarths')!;
    const before = income(s, 'p1');
    s = act(s, { type: 'build', province: deposit.id, building: 'extractor' });
    const after = income(s, 'p1');
    expect(after.gross.rareEarths - before.gross.rareEarths).toBe(R.buildings.extractor.output);
    expect(before.upkeep.gas).toBe(1); // the capital factory
  });

  it('rejects buildings in the wrong place or twice', () => {
    const s = two();
    const farm = PROVINCES.find((p) => p.nation === 'china' && p.kind === 'rural' && !p.deposit)!;
    expect(() => act(s, { type: 'build', province: farm.id, building: 'extractor' })).toThrow(/cannot be built/);
    expect(() => act(s, { type: 'build', province: 'beijing', building: 'factory' })).toThrow(/already has/);
    expect(() => act(s, { type: 'build', province: 'new-york', building: 'airbase' })).toThrow(/do not control/);
  });

  it('turn start pays income and upkeep, and unpaid troops desert', () => {
    let s = two();
    s.players[1].res.money = 0;
    for (let i = 0; i < 60; i++) place(s, 'tank', 'p2', 'chicago', 0);
    s = act(s, { type: 'endTurn' });
    expect(currentPlayer(s).id).toBe('p2');
    expect(currentPlayer(s).unpaid).toBe(true);
    expect(unitsOf(s, 'p2').length).toBeLessThan(60);
    expect(s.log.some((l) => l.includes('desert'))).toBe(true);
  });
});

describe('market and deals', () => {
  it('buying raises the price, selling lowers it, and prices drift back each round', () => {
    let s = two();
    const p0 = s.prices.oil;
    s = act(s, { type: 'buy', good: 'oil', qty: 5 });
    expect(s.prices.oil).toBeGreaterThan(p0);
    expect(s.players[0].res.oil).toBe(R.start.resources.oil + income(two(), 'p1').gross.oil - income(two(), 'p1').upkeep.oil + 5);
    const high = s.prices.oil;
    s = act(s, { type: 'endTurn' });
    s = act(s, { type: 'endTurn' });
    expect(s.prices.oil).toBeLessThan(high);
    const g0 = s.prices.gas;
    s = act(s, { type: 'sell', good: 'gas', qty: 2 });
    expect(s.prices.gas).toBeLessThan(g0);
    expect(quote(s, 'gas', 10, false)).toBeLessThan(quote(s, 'gas', 10, true));
  });

  it('a blockade cuts a nation off from the market', () => {
    const s = two();
    const zones = new Set(PROVINCES.filter((p) => p.nation === 'china').flatMap((p) => p.coast));
    s.units = s.units.filter((u) => !(u.owner === 'p1' && zones.has(u.at)));
    for (const z of zones) place(s, 'destroyer', 'p2', z);
    expect(blockaded(s, s.players[0])).toBe(true);
    expect(() => act(s, { type: 'buy', good: 'oil', qty: 1 })).toThrow(/blockaded/);
  });

  it('bots take deals worth 10% more to them and refuse worse ones; people answer on their turn', () => {
    let s = createWar([{ name: 'Ana', nation: 'china', bot: false }, { name: 'Bot', nation: 'russia', bot: true }], 1);
    const before = s.players[1].res.oil;
    s = act(s, { type: 'offer', to: 'p2', give: { money: 30 }, get: { oil: 2 } });
    expect(s.players[1].res.oil).toBe(before - 2);
    expect(() => act(s, { type: 'offer', to: 'p2', give: { money: 1 }, get: { oil: 5 } })).not.toThrow();
    expect(act(s, { type: 'offer', to: 'p2', give: { money: 1 }, get: { oil: 5 } }).players[1].res.oil).toBe(before - 2);

    let h = two();
    h = act(h, { type: 'offer', to: 'p2', give: { metals: 2 }, get: { money: 10 } });
    expect(h.deals).toHaveLength(1);
    h = act(h, { type: 'endTurn' });
    const m = h.players[1].res.metals;
    h = act(h, { type: 'answer', deal: h.deals[0].id, accept: true });
    expect(h.players[1].res.metals).toBe(m + 2);
    expect(h.deals).toHaveLength(0);
  });
});

describe('production and research', () => {
  it('infantry needs a city, tanks a factory, ships a shipyard and appear at sea; new units cannot move', () => {
    let s = two();
    const farm = PROVINCES.find((p) => p.nation === 'china' && p.kind === 'rural')!;
    expect(() => act(s, { type: 'recruit', province: farm.id, unit: 'infantry' })).toThrow(/cities/);
    expect(() => act(s, { type: 'recruit', province: 'shanghai', unit: 'tank' })).toThrow(/Factory/);
    s = act(s, { type: 'recruit', province: 'beijing', unit: 'tank' });
    expect(s.units.at(-1)).toMatchObject({ type: 'tank', at: 'beijing', movesLeft: 0 });
    s.provinces.shanghai.buildings.push('shipyard');
    s = act(s, { type: 'recruit', province: 'shanghai', unit: 'destroyer' });
    expect(provinceById.get('shanghai')!.coast).toContain(s.units.at(-1)!.at);
  });

  it('research spends points, raises combat values and unlocks units', () => {
    let s = two();
    expect(() => act(s, { type: 'recruit', province: 'beijing', unit: 'bomber' })).toThrow(/air tech 1/);
    s.players[0].rp = 100;
    s.players[0].res.money = 500;
    s = act(s, { type: 'research', track: 'air' });
    expect(s.players[0].tech.air).toBe(1);
    expect(s.players[0].rp).toBe(100 - R.tech.cost[0]);
    s = act(s, { type: 'recruit', province: 'beijing', unit: 'bomber' });
    expect(s.units.at(-1)!.type).toBe('bomber');
  });
});

describe('movement and combat', () => {
  it('captures an undefended neutral province and fights a defended one', () => {
    let s = two();
    const border = provinceById.get('wifi-china')!;
    const target = border.links.find((l) => provinceById.get(l)!.nation === 'russia')!;
    s.units = s.units.filter((u) => u.at !== target);
    const inf = place(s, 'infantry', 'p1', border.id);
    s = act(s, { type: 'move', units: [inf.id], to: target });
    expect(s.provinces[target].owner).toBe('p1');
    expect(s.lastBattle?.captured).toBe(true);

    // A strong stack against one defender, seeded: deterministic.
    let t = two();
    const tanks = Array.from({ length: 8 }, () => place(t, 'tank', 'p1', border.id, 2));
    const a = act(t, { type: 'move', units: tanks.map((u) => u.id), to: target });
    const b = act(t, { type: 'move', units: tanks.map((u) => u.id), to: target });
    expect(a.lastBattle).toEqual(b.lastBattle);
    expect(a.lastBattle?.won).toBe(true);
    t = a;
    expect(unitsOf(t, 'p1', target).length).toBeGreaterThan(0);
    expect(unitsOf(t, 'p1', target).every((u) => u.movesLeft === 0)).toBe(true);
  });

  it('crossing the sea needs sea control and transport space', () => {
    let s = two();
    const from = provinceById.get('shanghai')!;
    const zone = from.coast[0];
    const dest = zoneById.get(zone)!.coast.find((p) => provinceById.get(p)!.nation !== 'china' && !provinceById.get(from.id)!.links.includes(p))!;
    s.units = s.units.filter((u) => u.at !== zone);
    const inf = [place(s, 'infantry', 'p1', from.id), place(s, 'infantry', 'p1', from.id)];
    expect(() => act(s, { type: 'move', units: [inf[0].id], to: dest })).toThrow(/control/);
    place(s, 'destroyer', 'p1', zone);
    expect(seaControl(s, 'p1', zone)).toBe(true);
    expect(() => act(s, { type: 'move', units: [inf[0].id], to: dest })).toThrow(/Transports/);
    place(s, 'transport', 'p1', zone);
    s.units = s.units.filter((u) => u.at !== dest);
    s = act(s, { type: 'move', units: inf.map((u) => u.id), to: dest });
    expect(s.provinces[dest].owner).toBe('p1');
  });

  it('aircraft have a range and cannot take ground; ships fight at sea', () => {
    let s = two();
    const f = s.units.find((u) => u.owner === 'p1' && u.type === 'fighter')!;
    expect(() => act(s, { type: 'move', units: [f.id], to: 'new-york' })).toThrow(/range/);
    expect(legalTargets(s, [f.id])).not.toContain('new-york');

    const zone = provinceById.get('shanghai')!.coast[0];
    s.units = s.units.filter((u) => u.at !== zone);
    const fleet = Array.from({ length: 4 }, () => place(s, 'destroyer', 'p1', zoneById.get(zone)!.links[0], 2));
    place(s, 'transport', 'p2', zone);
    s = act(s, { type: 'move', units: fleet.map((u) => u.id), to: zone });
    expect(s.lastBattle?.won).toBe(true);
    expect(unitsOf(s, 'p1', zone).length).toBeGreaterThan(0);
  });
});

describe('victory', () => {
  it('taking the last rival capital wins by conquest', () => {
    let s = two();
    for (const p of PROVINCES) if (p.nation === 'usa' && p.id !== 'washington-dc') s.provinces[p.id].owner = 'p1';
    s.units = s.units.filter((u) => u.at !== 'washington-dc');
    const near = provinceById.get('washington-dc')!.links[0];
    const inf = place(s, 'infantry', 'p1', near);
    s = act(s, { type: 'move', units: [inf.id], to: 'washington-dc' });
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
  it('play complete seeded games to a result, and the state stays plain JSON', () => {
    for (const seed of [1, 2]) {
      let s = createWar(NATIONS.slice(0, 4).map((n) => ({ name: n.name, nation: n.id, bot: true })), seed, 15);
      s = runBots(s, 200);
      expect(s.winner).not.toBeNull();
      expect(JSON.parse(JSON.stringify(s))).toEqual(s);
      expect(s.stats.battles).toBeGreaterThan(0);
    }
  });

  it('a bot turn hands control to the next player', () => {
    const s = createWar([{ name: 'Bot', nation: 'germany', bot: true }, { name: 'Me', nation: 'uk', bot: false }], 9);
    const after = botTurn(s);
    expect(currentPlayer(after).id).toBe('p2');
  });
});
