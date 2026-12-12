import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AGES, BUILDINGS, ECONOMY, UNITS, WAR, normalizeMap } from '../src/war/data';
import {
  ageCheck, ageCost, allocateLabor, claimCost, command, commandUsed, createGame, crews, landmarkRounds, productionPreview,
  projectedStock, resolveRound, shelter, storageCap, submitOrders, validateOrder, viewFor,
} from '../src/war/engine';
import { createContext } from '../src/war/engine/context';
import { addUnit } from '../src/war/engine/state';
import { settleDeal } from '../src/war/engine/market';
import type { MapDef, Order, PlayerSetup, WarState } from '../src/war/types';

const MAP = normalizeMap(JSON.parse(readFileSync(new URL('./fixtures/war-mini-map.json', import.meta.url), 'utf8')), 'mini') as MapDef;
const seats = (n: number): PlayerSetup[] => Array.from({ length: n }, (_, i) => ({ name: `P${i + 1}`, kind: 'human' }));
const game = (n = 2, seed = 7) => createGame(seats(n), seed, { map: MAP });
const P1 = 'p1';
const cap = (s: WarState, id = P1) => s.players.find((p) => p.id === id)!.capital!;
const me = (s: WarState, id = P1) => s.players.find((p) => p.id === id)!;
const own = (s: WarState, province: string, id = P1) => {
  s.provinces[province].owner = id;
  delete s.tribes[province];
};
const play = (s: WarState, orders: Record<string, Order[]> = {}) => {
  for (const [pid, list] of Object.entries(orders)) {
    const r = submitOrders(s, pid, list);
    s = r.state;
  }
  return resolveRound(s);
};

describe('starting state (spec 3)', () => {
  it('matches the spec', () => {
    const s = game(4);
    expect(s.round).toBe(1);
    expect(s.season).toBe(0);
    expect(s.era).toBe(1);
    expect(s.roundLimit).toBe(90);
    for (const p of s.players) {
      expect(p.population).toBe(3);
      expect(p.stock.food).toBe(30);
      expect(p.stock.wood).toBe(40);
      expect(p.age).toBe(1);
      expect(s.provinces[p.capital!].buildings).toEqual(['campfire']);
      expect(s.units.filter((u) => u.owner === p.id).map((u) => u.type)).toEqual(['chief']);
      expect(shelter(s, p.id)).toBe(4);
      // Capital and its neighbours are revealed, plus the Crown.
      for (const n of MAP.provinces.find((x) => x.id === p.capital)!.links) expect(p.explored).toContain(n);
      expect(p.explored).toContain('throne');
    }
    // Three dens per homeland, at the same template slot in every homeland.
    const dens = Object.entries(s.tribes).filter(([, t]) => t.kind === 'den').map(([id]) => id);
    expect(dens).toHaveLength(3 * 4);
    const slots = (realm: number) => dens.filter((d) => d.startsWith(`h${realm}-`)).map((d) => d.slice(3)).sort();
    expect(slots(1)).toEqual(slots(0));
    // Seeded variation: one of each per homeland, same template slot.
    for (const kind of ['riverPlains', 'gameForest', 'richOre'] as const) {
      const ids = Object.entries(s.provinces).filter(([, p]) => p.variant === kind).map(([id]) => id.slice(3)).sort();
      expect(ids).toHaveLength(4);
      expect(new Set(ids).size).toBe(1);
    }
    expect(s.tribes.throne.count).toBe(WAR.tribes.throne.count);
    expect(Object.values(s.tribes).filter((t) => t.kind === 'camp')).toHaveLength(4 * 2);
  });

  it('round-trips through JSON and is deterministic', () => {
    const run = () => {
      let s = game(3, 99);
      for (let r = 0; r < 12; r++) s = play(s, { p1: [{ type: 'build', province: cap(s), building: 'hut' }] });
      return s;
    };
    const a = run();
    const b = run();
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(JSON.parse(JSON.stringify(a))).toEqual(a);
    const c = createGame(seats(3), 100, { map: MAP });
    expect(JSON.stringify(c)).not.toBe(JSON.stringify(game(3, 99)));
  });
});

describe('orders and projected stock (spec 2)', () => {
  it('orders cannot overspend', () => {
    const s = game();
    // 40 wood: a hut (15) and a palisade (30) do not both fit.
    const orders: Order[] = [
      { type: 'build', province: cap(s), building: 'hut' },
      { type: 'build', province: cap(s), building: 'palisade' },
    ];
    const r = submitOrders(s, P1, orders);
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0].index).toBe(1);
    expect(r.errors[0].error).toMatch(/Needs/);
    expect(r.state.orders[P1]).toHaveLength(1);
    expect(projectedStock(s, P1, orders).wood).toBe(25);
    // The original state is untouched.
    expect(s.orders[P1]).toBeUndefined();
  });

  it('rejects bad and foreign orders without throwing', () => {
    const s = game();
    expect(validateOrder(s, P1, { type: 'build', province: cap(s, 'p2'), building: 'hut' })).toMatch(/do not own/);
    expect(validateOrder(s, P1, { type: 'nonsense' } as unknown as Order)).toBe('Unknown order.');
    expect(validateOrder(s, P1, { type: 'build', province: cap(s), building: 'barracks' })).toMatch(/later age/);
    expect(validateOrder(s, P1, { type: 'setLabor', labor: { food: -1 } })).toBeTruthy();
    expect(validateOrder(s, 'p9', { type: 'ready' })).toBe('Unknown player.');
  });

  it('ready marks the player and initiative rotates every round', () => {
    let s = game(3);
    expect(s.initiative).toEqual(['p1', 'p2', 'p3']);
    s = submitOrders(s, 'p2', [{ type: 'ready' }]).state;
    expect(s.ready.p2).toBe(true);
    s = resolveRound(s);
    expect(s.ready.p2).toBe(false);
    expect(s.initiative).toEqual(['p2', 'p3', 'p1']);
    s = resolveRound(s);
    expect(s.initiative).toEqual(['p3', 'p1', 'p2']);
  });
});

describe('labor and yields (spec 4)', () => {
  it('fills the best slots first and puts spare workers to work', () => {
    const s = game();
    const a = allocateLabor(s, P1);
    // Capital: 5 slots, food 3 and wood 2 per worker.
    expect(a.placed.food).toBe(2);
    expect(a.placed.wood).toBe(1);
    expect(a.output.food).toBe(6);
    expect(a.output.wood).toBe(2);
    expect(a.idle).toBe(0);
    // Ask for more workers than slots: the rest go to the best free slot elsewhere (none here), so idle.
    me(s).population = 7;
    const b = allocateLabor(s, P1, { food: 7 });
    expect(b.placed.food).toBe(5);
    expect(b.noSlot.food).toBe(2);
    expect(b.idle).toBe(2);
    // Own a plains: the overflow goes there.
    own(s, 'h0-plains-2');
    const c = allocateLabor(s, P1, { food: 7 });
    expect(c.placed.food).toBe(7);
    expect(c.idle).toBe(0);
  });

  it('applies improvements, variants, tools and seasons', () => {
    const s = game();
    own(s, 'h0-plains-2');
    s.provinces['h0-plains-2'].variant = 'riverPlains';
    s.provinces['h0-plains-2'].buildings.push('farm');
    me(s).tech.tools = 1;
    me(s).labor = { food: 3, wood: 0, stone: 0, metal: 0, gold: 0, oil: 0, rare: 0 };
    me(s).population = 3;
    // 3 food base + 1 river + 1 farm + 1 tools = 6 per worker.
    expect(allocateLabor(s, P1).output.food).toBe(18);
    expect(productionPreview(s, P1).produced.food).toBe(18); // spring
    s.round = 3; // autumn
    expect(productionPreview(s, P1).produced.food).toBe(Math.floor(18 * 1.25));
    s.round = 4; // winter
    expect(productionPreview(s, P1).produced.food).toBe(9);
    // Metal is locked in the Camp age.
    own(s, 'h0-hills-1');
    me(s).labor = { food: 0, wood: 0, stone: 0, metal: 3, gold: 0, oil: 0, rare: 0 };
    expect(allocateLabor(s, P1).placed.metal).toBe(0);
  });

  it('wastes stock over the storage cap', () => {
    let s = game();
    expect(storageCap(s, P1, 'wood')).toBe(150);
    me(s).stock.wood = 149;
    s = resolveRound(s);
    expect(me(s).stock.wood).toBe(150);
    expect(s.reports[P1].wasted.wood).toBeGreaterThan(0);
    expect(s.reports[P1].events.some((e) => e.kind === 'wasted')).toBe(true);
  });
});

describe('survival (spec 3 and 5)', () => {
  it('starves soldiers first, then population, never below 1', () => {
    let s = game();
    const p = me(s);
    p.stock.food = 0;
    p.labor = { food: 0, wood: 3, stone: 0, metal: 0, gold: 0, oil: 0, rare: 0 };
    p.population = 6;
    s.provinces[cap(s)].buildings.push('hut', 'hut');
    addUnit(s, 'clubman', P1, cap(s));
    addUnit(s, 'scout', P1, cap(s));
    // 6 workers can fill 5 capital slots: food yield 0 since nobody is on food... spare worker may farm.
    const prod = productionPreview(s, P1);
    const missing = 8 - prod.produced.food; // 6 people + 2 soldiers eat 8
    s = resolveRound(s);
    const q = me(s);
    if (missing > 0) {
      const lost = Math.ceil(missing / ECONOMY.starvation.foodPerPersonLost);
      const soldiersLeft = s.units.filter((u) => u.owner === P1 && UNITS[u.type].people).length;
      expect(soldiersLeft).toBe(Math.max(0, 2 - lost));
      expect(q.starving).toBe(true);
      expect(s.stats.starvation).toBeGreaterThan(0);
    }
    // Long famine: population never drops below 1, the Chief survives.
    q.labor = { food: 0, wood: 0, stone: 1, metal: 0, gold: 0, oil: 0, rare: 0 };
    for (let i = 0; i < 10; i++) {
      me(s).stock.food = 0;
      s = resolveRound(s);
    }
    expect(me(s).population).toBeGreaterThanOrEqual(1);
    expect(s.units.some((u) => u.owner === P1 && u.type === 'chief')).toBe(true);
  });

  it('winter burns firewood or extra food and stops growth', () => {
    let s = game();
    s = resolveRound(resolveRound(resolveRound(s))); // to round 4 (winter)
    expect(s.round).toBe(4);
    expect(s.season).toBe(3);
    const p = me(s);
    const pop = p.population;
    p.stock.wood = 0;
    p.stock.food = 100;
    p.labor = { food: 0, wood: 0, stone: 0, metal: 0, gold: 0, oil: 0, rare: 0 };
    const prod = productionPreview(s, P1);
    expect(prod.firewoodNeeded).toBe(Math.ceil(pop / 4));
    s = resolveRound(s);
    expect(me(s).population).toBe(pop); // no growth in winter
    expect(s.reports[P1].events.some((e) => /firewood/.test(e.text))).toBe(true);
  });

  it('grows by one per hearth when fed and sheltered', () => {
    let s = game();
    s.provinces[cap(s)].buildings.push('hut');
    me(s).stock.food = 30;
    s = resolveRound(s); // spring: +1 and +1 spring bonus
    expect(me(s).population).toBe(5);
    expect(s.reports[P1].grown).toBe(2);
  });

  it('a scripted solo player survives the first winter and reaches Village by round 12', () => {
    let s = createGame([{ name: 'Solo', kind: 'human' }], 3, { map: MAP });
    const c = cap(s);
    const prefer = ['forest', 'pass', 'hills', 'plains', 'coast'];
    const rank = (id: string) => {
      const k = prefer.findIndex((t) => id.includes(t));
      return k === 0 && ownedIds().some((o) => o.includes('forest')) ? prefer.length : k;
    };
    const ownedIds = () => Object.keys(s.provinces).filter((id) => s.provinces[id].owner === P1);
    /** Fewest food workers that keep food income at `target` or more; the rest on wood and 1 on stone. */
    const laborFor = (target: number) => {
      const p = me(s);
      const n = p.population;
      for (let food = 1; food <= n; food++) {
        const stone = n - food >= 2 && p.stock.stone < 15 ? 1 : 0;
        const labor = { food, wood: n - food - stone, stone, metal: 0, gold: 0, oil: 0, rare: 0 };
        const trial = JSON.parse(JSON.stringify(s)) as WarState;
        me(trial).labor = labor;
        if (productionPreview(trial, P1).net.food >= target || food === n) return labor;
      }
      return me(s).labor;
    };
    let villageAt = 0;
    let aliveAfterWinter = false;
    for (let r = 1; r <= 14 && !villageAt; r++) {
      const p = me(s);
      const orders: Order[] = [];
      if (r === 2) orders.push({ type: 'train', province: c, building: 'campfire', unit: 'scout', count: 1 });
      // The Chief and the scout claim the homeland: forests first, then hills, then plains.
      const peopleNow = p.population + s.units.filter((u) => u.owner === P1 && u.type === 'scout').length;
      const needHut = peopleNow < 7 && shelter(s, P1) - peopleNow < 2;
      let wood = p.stock.wood - (needHut ? 15 : 0);
      const taken = new Set<string>();
      for (const u of s.units.filter((x) => x.owner === P1 && (x.type === 'scout' || x.type === 'chief') && x.readyRound <= s.round)) {
        const links = MAP.provinces.find((x) => x.id === u.at)!.links;
        const options = links
          .filter((n) => s.provinces[n].owner === 'neutral' && !s.tribes[n] && !taken.has(n) && MAP.provinces.find((x) => x.id === n)!.region === 'homeland')
          .sort((a, b) => rank(a) - rank(b));
        const cost = claimCost(s, P1).wood! * (taken.size + 1);
        const to = options[0] && wood >= cost && ownedIds().length + taken.size < 3 ? options[0] : s.provinces[u.at].owner === P1 ? null : links.find((n) => s.provinces[n].owner === P1);
        if (!to) continue;
        if (options[0] === to) {
          taken.add(to);
          wood -= claimCost(s, P1).wood!;
        }
        orders.push({ type: 'move', units: [u.id], to });
      }
      if (!validateOrder(s, P1, { type: 'research', track: 'tools' })) orders.push({ type: 'research', track: 'tools' });
      const people = p.population + s.units.filter((u) => u.owner === P1 && u.type === 'scout').length;
      const growing = people < 7;
      orders.push({ type: 'setGrowth', on: growing });
      const want: Order[] = [];
      if (needHut) want.push({ type: 'build', province: c, building: 'hut' });
      if (ownedIds().length >= 3 && !s.provinces[c].buildings.includes('farm')) want.push({ type: 'build', province: c, building: 'farm' });
      const hills = ownedIds().find((id) => id.includes('hills') && !s.provinces[id].buildings.includes('quarry'));
      if (hills) want.push({ type: 'build', province: hills, building: 'quarry' });
      const forest = ownedIds().find((id) => id.includes('forest') && !s.provinces[id].buildings.includes('lumberCamp'));
      if (forest) want.push({ type: 'build', province: forest, building: 'lumberCamp' });
      for (const o of want) if (!validateOrder(s, P1, o)) orders.push(o);
      orders.push({ type: 'setLabor', labor: laborFor(growing && p.stock.food < 25 ? 3 : p.stock.food < 60 ? 2 : 0) });
      if (!ageCheck(s, P1)) orders.push({ type: 'startAge', landmark: 'A' });
      const res = submitOrders(s, P1, orders);
      s = resolveRound(res.state);
      if (s.round === 5) aliveAfterWinter = me(s).population >= 3 && s.reports[P1].starved === 0;
      if (me(s).age >= 2) villageAt = s.round - 1;
    }
    expect(aliveAfterWinter).toBe(true);
    expect(villageAt).toBeGreaterThan(0);
    expect(villageAt).toBeLessThanOrEqual(12);
  });
});

describe('construction and training (spec 7, 8)', () => {
  it('limits crews and finishes after build time', () => {
    let s = game();
    me(s).stock.wood = 150;
    me(s).stock.stone = 50;
    own(s, 'h0-plains-2');
    own(s, 'h0-forest-1');
    expect(crews(s, P1)).toBe(2);
    const r = submitOrders(s, P1, [
      { type: 'build', province: cap(s), building: 'hut' },
      { type: 'build', province: 'h0-plains-2', building: 'farm' },
      { type: 'build', province: 'h0-forest-1', building: 'lumberCamp' },
    ]);
    expect(r.errors.map((e) => e.index)).toEqual([2]);
    expect(r.errors[0].error).toMatch(/crews/);
    s = resolveRound(r.state);
    expect(s.provinces[cap(s)].buildings).toContain('hut');
    expect(s.queues.construction).toHaveLength(0);
    // Dock takes 2 rounds.
    own(s, 'h0-coast-1');
    me(s).stock.wood = 100;
    s = play(s, { p1: [{ type: 'build', province: 'h0-coast-1', building: 'dock' }] });
    expect(s.provinces['h0-coast-1'].buildings).not.toContain('dock');
    s = resolveRound(s);
    expect(s.provinces['h0-coast-1'].buildings).toContain('dock');
  });

  it('cancel refunds half', () => {
    let s = game();
    s = submitOrders(s, P1, [{ type: 'build', province: cap(s), building: 'hut' }]).state;
    // Put the job in the queue without finishing it.
    s.queues.construction.push({ id: 999, player: P1, province: cap(s), building: 'palisade', roundsLeft: 2, paid: { wood: 30 } });
    const wood = me(s).stock.wood;
    s = submitOrders(s, P1, [{ type: 'cancelBuild', job: 999 }]).state;
    s = resolveRound(s);
    expect(s.queues.construction.find((j) => j.id === 999)).toBeUndefined();
    expect(me(s).stock.wood).toBeGreaterThanOrEqual(wood + 15 - 1);
  });

  it('trains batches with Command, people and time', () => {
    let s = game();
    const p = me(s);
    p.age = 2;
    p.population = 10;
    p.stock = { ...p.stock, food: 500, wood: 500, stone: 200, metal: 100 };
    s.provinces[cap(s)].buildings.push('barracks', 'house', 'house');
    expect(command(s, P1)).toBe(6 + 3 * 2 + 2);
    const bad = submitOrders(s, P1, [{ type: 'train', province: cap(s), building: 'barracks', unit: 'spearman', count: 4 }]);
    expect(bad.errors[0].error).toMatch(/batch/);
    const ok = submitOrders(s, P1, [{ type: 'train', province: cap(s), building: 'barracks', unit: 'spearman', count: 3 }]);
    expect(ok.errors).toEqual([]);
    s = resolveRound(ok.state);
    expect(me(s).population).toBeLessThanOrEqual(10 - 3 + 2);
    const spears = s.units.filter((u) => u.owner === P1 && u.type === 'spearman');
    expect(spears).toHaveLength(3);
    expect(spears[0].readyRound).toBe(s.round);
    expect(commandUsed(s, P1)).toBe(3);
    // Command cap: fill it and the next batch is refused.
    for (let i = 0; i < 11; i++) addUnit(s, 'clubman', P1, cap(s));
    const capped = submitOrders(s, P1, [{ type: 'train', province: cap(s), building: 'barracks', unit: 'spearman', count: 1 }]);
    expect(capped.errors[0].error).toMatch(/Command/);
  });

  it('ships appear in the sea zone', () => {
    let s = game();
    own(s, 'h0-coast-1');
    s.provinces['h0-coast-1'].buildings.push('dock');
    me(s).stock.wood = 50;
    s = play(s, { p1: [{ type: 'train', province: 'h0-coast-1', building: 'dock', unit: 'raft', count: 1 }] });
    expect(s.units.find((u) => u.type === 'raft')!.at).toBe('sea-0');
  });
});

describe('ages, landmarks and research (spec 6)', () => {
  const villageReady = (s: WarState) => {
    const p = me(s);
    p.population = 6;
    p.stock = { ...p.stock, food: 100, wood: 100, stone: 40 };
    s.provinces[cap(s)].buildings.push('hut', 'hut');
    own(s, 'h0-plains-1');
    own(s, 'h0-plains-2');
  };

  it('completes the landmark after its rounds and starts the age', () => {
    let s = game();
    expect(ageCheck(s, P1)).toMatch(/people/);
    villageReady(s);
    expect(ageCheck(s, P1)).toBeNull();
    expect(ageCost(s, P1)).toEqual(AGES[1].cost);
    s = play(s, { p1: [{ type: 'startAge', landmark: 'A' }] });
    expect(s.queues.landmark).toHaveLength(1);
    expect(me(s).age).toBe(1);
    expect(s.news.some((n) => n.kind === 'landmark')).toBe(true);
    s = resolveRound(s);
    expect(me(s).age).toBe(2);
    expect(me(s).landmarks).toEqual(['granaryMound']);
    expect(storageCap(s, P1, 'food')).toBe(150 + 100 + 100);
    expect(storageCap(s, P1, 'wood')).toBe(150 + 100);
    expect(s.news.some((n) => n.kind === 'age')).toBe(true);
    // Only one landmark at a time.
    expect(ageCheck(s, P1)).toMatch(/people|provinces|Needs/);
  });

  it('gives the era-clock discount and a faster landmark to players behind', () => {
    const s = game();
    villageReady(s);
    expect(landmarkRounds(s, P1)).toBe(2);
    s.era = 3;
    expect(ageCost(s, P1)).toEqual(Object.fromEntries(Object.entries(AGES[1].cost!).map(([r, v]) => [r, Math.round(v! * (1 - ECONOMY.eraClock.behindDiscount))])));
    expect(landmarkRounds(s, P1)).toBe(1);
  });

  it('era clock follows the pace', () => {
    let s = game();
    for (let r = 1; r < 12; r++) s = resolveRound(s);
    expect(s.round).toBe(12);
    expect(s.era).toBe(2);
    const quick = createGame(seats(2), 1, { map: MAP, pace: 'quick' });
    expect(quick.roundLimit).toBe(60);
  });

  it('research spends points and needs the age', () => {
    let s = game();
    me(s).research = 6;
    expect(validateOrder(s, P1, { type: 'research', track: 'land' })).toMatch(/Village/);
    s = play(s, { p1: [{ type: 'research', track: 'tools' }] });
    expect(me(s).tech.tools).toBe(1);
    expect(me(s).research).toBe(1); // 6 - 6 + 1 base
  });
});

describe('claims (spec 4.6)', () => {
  it('cost escalates with provinces owned and is paid at resolution', () => {
    const s = game(2);
    // Numbers come from data/war/rules/economy.json (claims).
    const C = ECONOMY.claims;
    const expected = (owned: number, age: number) => {
      const out: Record<string, number> = { wood: C.baseWood + C.woodPerExtra * Math.max(0, owned - C.freeProvinces) };
      const gold = age >= C.goldFromAge ? C.goldPerExtra * Math.max(0, owned - C.goldFreeProvinces) : 0;
      if (gold > 0) out.gold = gold;
      return out;
    };
    expect(claimCost(s, P1)).toEqual(expected(1, 1));
    for (const id of ['h0-plains-1', 'h0-plains-2', 'h0-plains-3', 'h0-forest-1', 'h0-forest-2']) own(s, id);
    expect(claimCost(s, P1)).toEqual(expected(6, 1));
    me(s).age = 2;
    for (const id of ['h0-forest-3', 'h0-hills-1', 'h0-hills-2', 'h0-oil']) own(s, id);
    expect(claimCost(s, P1)).toEqual(expected(10, 2));
    const cost = claimCost(s, P1).wood!;
    expect(cost).toBeGreaterThan(expected(6, 1).wood);
  });

  it('a unit standing on wild land claims it when the player can pay', () => {
    let s = game();
    const chief = s.units.find((u) => u.owner === P1 && u.type === 'chief')!;
    const target = MAP.provinces.find((p) => p.id === cap(s))!.links.find((n) => !s.tribes[n])!;
    s = play(s, { p1: [{ type: 'move', units: [chief.id], to: target }] });
    expect(s.provinces[target].owner).toBe(P1);
    expect(me(s).stock.wood).toBeLessThan(40 + 3);
    expect(s.reports[P1].events.some((e) => e.kind === 'claimed')).toBe(true);
  });
});

describe('market and deals (spec 4.7)', () => {
  it('needs a market and moves prices', () => {
    let s = game();
    expect(validateOrder(s, P1, { type: 'buy', good: 'food', qty: 10 })).toMatch(/market/);
    me(s).age = 2;
    s.provinces[cap(s)].buildings.push('townHall', 'market');
    me(s).stock.gold = 100;
    const before = s.prices.food;
    s = play(s, { p1: [{ type: 'buy', good: 'food', qty: 20 }] });
    expect(me(s).stock.gold).toBeLessThan(100);
    expect(s.prices.food).toBeGreaterThan(before * 0.99);
  });

  it('deals are blocked before round 20, then settle when accepted', () => {
    let s = game();
    me(s).stock.wood = 50;
    expect(validateOrder(s, P1, { type: 'offerDeal', target: 'p2', give: { wood: 10 }, get: { food: 10 } })).toMatch(/round 20/);
    s.round = 20;
    expect(validateOrder(s, P1, { type: 'offerDeal', target: 'p2', give: { wood: 10 }, get: { food: 10 } })).toBeNull();
    const { ctx } = createContext(s);
    expect(settleDeal(s, ctx, { id: 1, kind: 'deal', from: P1, to: 'p2', round: 20, give: { wood: 10 }, get: { food: 10 } })).toBe(true);
    expect(me(s).stock.wood).toBe(40);
    expect(me(s, 'p2').stock.wood).toBe(50);
    expect(me(s).stock.food).toBe(40);
  });
});

describe('fog of war (spec 17)', () => {
  it('shows only what the player sees', () => {
    const s = game(4);
    addUnit(s, 'clubman', 'p3', cap(s, 'p3'));
    const v = viewFor(s, P1);
    expect(v.self.id).toBe(P1);
    expect(v.units.every((u) => u.owner === P1 || v.provinces[u.at]?.visible)).toBe(true);
    expect(v.units.some((u) => u.owner === 'p3')).toBe(false);
    expect(v.provinces[cap(s, 'p3')].visible).toBe(false);
    expect(v.provinces[cap(s, 'p3')].owner).toBeUndefined();
    expect(v.provinces.throne.owner).toBe('neutral');
    expect(v.provinces.throne.tribe).toBeUndefined();
    expect(v.queues.construction).toEqual([]);
    expect(v.players).toHaveLength(4);
    expect(v.tip).toBe(ECONOMY.onboarding['1']);
    expect((v as unknown as { rng?: number }).rng).toBeUndefined();
    expect(JSON.parse(JSON.stringify(v))).toEqual(v);
  });
});

describe('game length', () => {
  it('always ends by the last round', () => {
    let s = createGame(seats(4), 5, { map: MAP, pace: 'quick' });
    let guard = 0;
    while (!s.winner && guard++ < 200) s = resolveRound(s);
    expect(s.winner).not.toBeNull();
    expect(s.winner!.round).toBeLessThanOrEqual(s.roundLimit);
  });

  it('buildings data is consistent', () => {
    for (const [id, b] of Object.entries(BUILDINGS)) {
      for (const t of b.trains ?? []) expect(UNITS[t].builtAt, `${id} trains ${t}`).toContain(id);
    }
    for (const [id, u] of Object.entries(UNITS)) for (const b of u.builtAt) expect(BUILDINGS[b].trains, `${id} at ${b}`).toContain(id);
  });
});
