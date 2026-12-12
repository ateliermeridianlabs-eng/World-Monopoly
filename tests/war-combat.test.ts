import { describe, expect, it } from 'vitest';
import { UNITS, WAR } from '../src/war/data';
import { battleOdds, legalDestinations, unitStrength, validateMove, viewFor } from '../src/war/engine';
import { casualtyValue, defenseBonus, fightBattle, simulateBattle } from '../src/war/engine/combat';
import type { Fighter } from '../src/war/engine/combat';
import { inSupply } from '../src/war/engine/supply';
import { growTribes, tribeStrength } from '../src/war/engine/tribes';
import type { Order, WarState } from '../src/war/types';
import { MAP, ctxFor, game, ids, me, newsText, own, play, put, setRound, unitsAt, war } from './war-helpers';

const f = (id: number, attack: number, defense: number, extra: Partial<Fighter> = {}): Fighter => ({
  id, type: 'clubman', attack, defense, value: 10 + id, domain: 'land', hp: 1, shipsOnly: false, siege: false, noAttack: false, ...extra,
});

describe('battle core (spec 10)', () => {
  it('is deterministic for a seed and lasts at most 3 rounds', () => {
    const setup = { attackers: [f(1, 3, 3), f(2, 3, 3)], defenders: [f(3, 3, 3), f(4, 3, 3)], absorbFirstHit: false, bombard: [] };
    const a = simulateBattle(setup, { rng: 42 });
    const b = simulateBattle(setup, { rng: 42 });
    expect(a).toEqual(b);
    expect(a.rounds).toBeLessThanOrEqual(WAR.combat.maxRounds);
  });

  it('a value of 10 always hits and 0 never hits', () => {
    const out = simulateBattle({ attackers: [f(1, 10, 0), f(2, 10, 0)], defenders: [f(3, 0, 0), f(4, 0, 0)], absorbFirstHit: false, bombard: [] }, { rng: 1 });
    expect(out.attackerWon).toBe(true);
    expect(out.rounds).toBe(1);
    expect(out.attackersLost).toHaveLength(0);
  });

  it('walls absorb the first hit of the battle', () => {
    const base = { attackers: [f(1, 10, 0)], defenders: [f(3, 0, 0)], bombard: [] };
    expect(simulateBattle({ ...base, absorbFirstHit: false }, { rng: 1 }).rounds).toBe(1);
    expect(simulateBattle({ ...base, absorbFirstHit: true }, { rng: 1 }).rounds).toBe(2);
  });

  it('losses are cheapest first and the Chief goes last', () => {
    const chief = f(9, 0, 0, { type: 'chief', value: casualtyValue('chief') });
    const out = simulateBattle({ attackers: [f(1, 10, 0)], defenders: [chief, f(3, 0, 0, { value: 5 })], absorbFirstHit: false, bombard: [] }, { rng: 1 });
    expect(out.defendersLost.map((x) => x.id)).toEqual([3, 9]);
    expect(casualtyValue('chief')).toBeGreaterThan(casualtyValue('tank'));
  });

  it('carriers take two hits and submarines hit only ships', () => {
    const carrier = f(5, 0, 0, { type: 'carrier', domain: 'sea', hp: 2, value: 999 });
    let out = simulateBattle({ attackers: [f(1, 10, 0, { domain: 'sea' })], defenders: [carrier], absorbFirstHit: false, bombard: [] }, { rng: 3 });
    expect(out.rounds).toBe(2);
    const sub = f(1, 10, 0, { domain: 'sea', shipsOnly: true });
    out = simulateBattle({ attackers: [sub], defenders: [f(3, 0, 0)], absorbFirstHit: false, bombard: [] }, { rng: 3 });
    expect(out.defendersLost).toHaveLength(0);
  });

  it('scouts alone are destroyed outright', () => {
    const out = simulateBattle({ attackers: [f(1, 2, 2)], defenders: [f(3, 0, 1, { noAttack: true })], absorbFirstHit: false, bombard: [] }, { rng: 1 });
    expect(out.attackerWon).toBe(true);
    expect(out.rounds).toBe(0);
  });

  it('bombard fires before the battle', () => {
    const out = simulateBattle({ attackers: [f(1, 0, 0)], defenders: [f(3, 0, 0)], absorbFirstHit: false, bombard: [10] }, { rng: 1 });
    expect(out.attackerWon).toBe(true);
    expect(out.rounds).toBe(0);
  });
});

describe('modifiers (spec 10, 9)', () => {
  it('terrain, palisade or walls and the Chief stack to +3; siege ignores fortifications', () => {
    const s = game(2);
    own(s, 'h0-pass-1');
    expect(defenseBonus(s, 'h0-pass-1', 'p1', false)).toBe(1);
    s.provinces['h0-pass-1'].buildings.push('walls');
    expect(defenseBonus(s, 'h0-pass-1', 'p1', false)).toBe(3);
    put(s, 'p1', 'chief', 'h0-pass-1');
    expect(defenseBonus(s, 'h0-pass-1', 'p1', false)).toBe(3); // capped
    expect(defenseBonus(s, 'h0-pass-1', 'p1', true)).toBe(2); // terrain + Chief
  });

  it('tech, Traitor, supply, hunger, Leader and Rebel modifiers', () => {
    const s = game(2);
    setRound(s, 25);
    const [club] = put(s, 'p1', 'clubman', me(s).capital!);
    expect(unitStrength(s, club, 'attack', club.at)).toBe(2);
    me(s).tech.land = 3;
    expect(unitStrength(s, club, 'attack', club.at)).toBe(4);
    expect(unitStrength(s, club, 'defense', club.at)).toBe(3);
    s.diplomacy.marks.p1 = { traitorUntil: 30, noPactsUntil: 30 };
    expect(unitStrength(s, club, 'defense', club.at)).toBe(2);
    me(s).starving = true;
    expect(unitStrength(s, club, 'attack', club.at)).toBe(3);
    me(s).starving = false;
    club.at = 'march-0-b'; // two steps from anything p1 owns
    expect(inSupply(s, 'p1', 'march-0-b')).toBe(false);
    expect(unitStrength(s, club, 'attack', club.at)).toBe(3);
    club.at = me(s).capital!;
    war(s, 'p1', 'p2');
    s.diplomacy.leader = 'p2';
    expect(unitStrength(s, club, 'attack', club.at, 'p2')).toBe(5);
    s.diplomacy.leader = null;
    me(s).rebel = true;
    me(s).rebelTarget = 'p2';
    expect(unitStrength(s, club, 'attack', club.at, 'p2')).toBe(5);
  });

  it('tribes get era strength at the Crown', () => {
    const s = game(2);
    s.era = 3;
    expect(tribeStrength(s, s.tribes['gate-0'])).toEqual({ attack: 5, defense: 5 });
    expect(tribeStrength(s, { kind: 'den', count: 2, lastGrowth: 0 })).toEqual({ attack: 2, defense: 2 });
  });
});

describe('movement (spec 10)', () => {
  it('moves one step, and two steps for move-2 units through friendly land', () => {
    let s = game(2);
    const cap = me(s).capital!;
    const [scout] = put(s, 'p1', 'scout', cap);
    const [club] = put(s, 'p1', 'clubman', cap);
    own(s, 'h0-plains-1');
    delete s.tribes['h0-hills-1'];
    expect(validateMove(s, 'p1', { type: 'move', units: [club.id], to: 'h0-hills-1' })).toMatch(/Too far/);
    s = play(s, { p1: [{ type: 'move', units: [scout.id], to: 'h0-hills-1' }, { type: 'move', units: [club.id], to: 'h0-plains-1' }] });
    expect(s.units.find((u) => u.id === scout.id)!.at).toBe('h0-hills-1');
    expect(s.units.find((u) => u.id === club.id)!.at).toBe('h0-plains-1');
  });

  it('new units cannot move, scouts cannot attack, peace blocks entry', () => {
    const s = game(2);
    const cap = me(s).capital!;
    const [fresh] = put(s, 'p1', 'clubman', cap);
    fresh.readyRound = s.round + 1;
    expect(validateMove(s, 'p1', { type: 'move', units: [fresh.id], to: 'h0-plains-1' })).toMatch(/New units/);
    const den = Object.keys(s.tribes).find((id) => s.tribes[id].kind === 'den' && id.startsWith('h0-'))!;
    const [scout] = put(s, 'p1', 'scout', MAP_NEIGHBOUR(den, s));
    expect(validateMove(s, 'p1', { type: 'move', units: [scout.id], to: den })).toMatch(/Scouts cannot attack/);
    own(s, 'march-0-c', 'p2');
    const [c2] = put(s, 'p1', 'clubman', 'march-0-b');
    delete s.tribes['march-0-c'];
    expect(validateMove(s, 'p1', { type: 'move', units: [c2.id], to: 'march-0-c' })).toMatch(/not at war/);
  });

  it('attacking a den clears it with a reward, then the claim step takes the land', () => {
    let s = game(2);
    const den = Object.keys(s.tribes).find((id) => s.tribes[id].kind === 'den' && id.startsWith('h0-'))!;
    const from = MAP_NEIGHBOUR(den, s);
    own(s, from);
    const army = put(s, 'p1', 'swordsman', from, 6);
    me(s).stock.wood = 100;
    const food = me(s).stock.food;
    s = play(s, { p1: [{ type: 'move', units: ids(army), to: den }] });
    expect(s.tribes[den]).toBeUndefined();
    expect(s.provinces[den].owner).toBe('p1');
    expect(s.reports.p1.battles[0].tribeLost).toBe(2);
    expect(s.reports.p1.events.some((e) => e.kind === 'cleared')).toBe(true);
    expect(me(s).stock.food).toBeGreaterThan(food - 20); // +25 food reward offsets upkeep
  });

  it('captures an enemy province at war; siege alone cannot capture', () => {
    let s = game(2);
    setRound(s, 31);
    war(s, 'p1', 'p2');
    own(s, 'march-0-b');
    own(s, 'march-0-c', 'p2');
    me(s).stock.gold = 500;
    const cats = put(s, 'p1', 'catapult', 'march-0-b', 3);
    s = play(s, { p1: [{ type: 'move', units: ids(cats), to: 'march-0-c' }] });
    expect(s.provinces['march-0-c'].owner).toBe('p2');
    expect(unitsAt(s, 'march-0-b', 'p1')).toHaveLength(3);
    const army = put(s, 'p1', 'infantry', 'march-0-b', 3);
    s = play(s, { p1: [{ type: 'move', units: ids(army), to: 'march-0-c' }] });
    expect(s.provinces['march-0-c'].owner).toBe('p1');
    expect(s.reports.p2.battles[0].captured).toBe(true);
    expect(me(s, 'p2').rebelTarget).toBe('p1');
  });

  it('capitals are safe before round 30; a captured capital is looted and the court moves', () => {
    let s = game(2);
    setRound(s, 25);
    war(s, 'p1', 'p2');
    const cap2 = me(s, 'p2').capital!;
    own(s, 'h1-plains-2');
    const army = put(s, 'p1', 'infantry', 'h1-plains-2', 5);
    expect(validateMove(s, 'p1', { type: 'move', units: ids(army), to: cap2 })).toMatch(/Capitals cannot be attacked before round 30/);
    setRound(s, 30);
    own(s, 'h1-coast-2', 'p2');
    s.provinces['h1-coast-2'].buildings.push('townHall');
    me(s, 'p2').stock = { food: 100, wood: 100, stone: 40, metal: 0, gold: 100, oil: 0, rare: 0 };
    s.units = s.units.filter((u) => !(u.owner === 'p2' && u.type === 'chief'));
    const woodBefore = me(s).stock.wood;
    s = play(s, { p1: [{ type: 'move', units: ids(army), to: cap2 }] });
    expect(s.provinces[cap2].owner).toBe('p1');
    expect(me(s, 'p2').capital).toBe('h1-coast-2');
    expect(me(s, 'p2').halfProductionUntil).toBe(30 + WAR.capitalLoss.halfProductionRounds);
    expect(me(s).stock.wood).toBeGreaterThanOrEqual(woodBefore + 25 - 5);
    expect(newsText(s)).toMatch(/captured P2's capital/);
  });

  it('ships fight at sea and landings need boat space; bombard supports them', () => {
    let s = game(2);
    setRound(s, 31);
    war(s, 'p1', 'p2');
    own(s, 'h0-coast-1');
    put(s, 'p2', 'destroyer', 'sea-1', 1);
    const fleet = put(s, 'p1', 'destroyer', 'sea-0', 4);
    expect(validateMove(s, 'p1', { type: 'move', units: ids(fleet), to: 'sea-1' })).toBeNull();
    // Landing on the isle from the coast.
    const troops = put(s, 'p1', 'infantry', 'h0-coast-1', 3);
    expect(validateMove(s, 'p1', { type: 'move', units: ids(troops), to: 'isle-0' })).toMatch(/boat space/);
    put(s, 'p1', 'transport', 'sea-0', 1);
    expect(validateMove(s, 'p1', { type: 'move', units: ids(troops), to: 'isle-0' })).toBeNull();
    s = play(s, { p1: [{ type: 'move', units: ids(fleet), to: 'sea-1' }, { type: 'move', units: ids(troops), to: 'isle-0' }] }, false);
    expect(s.reports.p1.battles.some((b) => b.at === 'sea-1')).toBe(true);
    expect(s.reports.p1.battles.some((b) => b.at === 'isle-0')).toBe(true);
  });

  it('aircraft strike in range and return to base', () => {
    let s = game(2);
    setRound(s, 61);
    war(s, 'p1', 'p2');
    own(s, 'march-0-a');
    s.provinces['march-0-a'].buildings.push('airbase');
    own(s, 'march-0-c', 'p2');
    put(s, 'p2', 'clubman', 'march-0-c', 1);
    const planes = put(s, 'p1', 'bomber', 'march-0-a', 2);
    expect(validateMove(s, 'p1', { type: 'move', units: ids(planes), to: 'h3-capital' })).toMatch(/Out of range|strike/);
    s = play(s, { p1: [{ type: 'move', units: ids(planes), to: 'march-0-c' }] });
    expect(s.reports.p1.battles[0].at).toBe('march-0-c');
    expect(s.provinces['march-0-c'].owner).toBe('p2');
    for (const u of s.units.filter((x) => x.type === 'bomber')) expect(u.at).toBe('march-0-a');
  });

  it('legal destinations and odds', () => {
    const s = game(2);
    const cap = me(s).capital!;
    const [club] = put(s, 'p1', 'clubman', cap);
    const dest = legalDestinations(s, 'p1', [club.id]);
    expect(dest.length).toBeGreaterThan(0);
    for (const d of dest) expect(validateMove(s, 'p1', { type: 'move', units: [club.id], to: d })).toBeNull();
    const den = Object.keys(s.tribes).find((id) => s.tribes[id].kind === 'den' && id.startsWith('h0-'))!;
    const from = MAP_NEIGHBOUR(den, s);
    const one = put(s, 'p1', 'clubman', from, 1);
    const many = put(s, 'p1', 'swordsman', from, 6);
    const lo = battleOdds(s, 'p1', ids(one), den);
    const hi = battleOdds(s, 'p1', ids(many), den);
    expect(lo).toBeGreaterThanOrEqual(0);
    expect(hi).toBeGreaterThan(lo);
    expect(hi).toBeLessThanOrEqual(1);
  });
});

describe('supply and attrition (spec 10, 5)', () => {
  it('stacks outside supply lose units: 1 normally, 2 in winter, 0 in summer; the Chief never', () => {
    let s = game(2);
    put(s, 'p1', 'clubman', 'march-0-b', 3);
    put(s, 'p1', 'chief', 'march-0-b');
    me(s).stock.food = 200;
    setRound(s, 5); // spring
    s = play(s);
    expect(unitsAt(s, 'march-0-b', 'p1').filter((u) => u.type === 'clubman')).toHaveLength(2);
    s = play(s); // round 6, summer
    expect(unitsAt(s, 'march-0-b', 'p1').filter((u) => u.type === 'clubman')).toHaveLength(2);
    s = play(s); // autumn
    s = play(s); // winter
    expect(unitsAt(s, 'march-0-b', 'p1').filter((u) => u.type === 'clubman')).toHaveLength(0);
    expect(unitsAt(s, 'march-0-b', 'p1').some((u) => u.type === 'chief')).toBe(true);
  });
});

describe('tribes (spec 11)', () => {
  it('regrow while unowned, up to their cap; the Throne stops in the Reckoning', () => {
    const s = game(2);
    const camp = Object.keys(s.tribes).find((id) => s.tribes[id].kind === 'camp')!;
    const { ctx } = ctxFor(s);
    setRound(s, 8);
    growTribes(s, ctx);
    expect(s.tribes[camp].count).toBe(WAR.tribes.camp.count); // era 1 cap: max(3, 2)
    s.era = Math.floor(WAR.tribes.camp.count / WAR.tribes.camp.maxPerEra) + 1; // first era whose cap passes the start count
    setRound(s, 16);
    growTribes(s, ctx);
    expect(s.tribes[camp].count).toBe(WAR.tribes.camp.count + 1);
    for (let r = 17; r <= 200; r++) { setRound(s, r); s.era = 5; if (r < 75) growTribes(s, ctx); }
    expect(s.tribes['gate-0'].count).toBe(WAR.tribes.gate.max);
    const t = s.tribes.throne.count;
    setRound(s, 80);
    s.tribes.throne.lastGrowth = 0;
    s.tribes.throne.count = 9;
    growTribes(s, ctx);
    expect(s.tribes.throne.count).toBe(9);
    expect(t).toBeLessThanOrEqual(WAR.tribes.throne.max);
  });
});

describe('a full battle against a player', () => {
  it('reports to both sides and counts the first PvP battle', () => {
    const s = game(2);
    setRound(s, 31);
    war(s, 'p1', 'p2');
    own(s, 'march-0-b');
    own(s, 'march-0-c', 'p2');
    put(s, 'p2', 'clubman', 'march-0-c', 2);
    const army = put(s, 'p1', 'infantry', 'march-0-b', 3);
    const { ctx, log } = ctxFor(s);
    const rep = fightBattle(s, ctx, { attacker: 'p1', units: army, at: 'march-0-c', from: 'march-0-b' });
    expect(rep.defender).toBe('p2');
    expect(log.battles.p1).toHaveLength(1);
    expect(log.battles.p2).toHaveLength(1);
    expect(s.stats.firstPvpBattle).toBe(31);
    // The defender's view sees the attacker's report via its own report next round.
    expect(viewFor(s, 'p2').me).toBe('p2');
    expect(UNITS.infantry.attack).toBeGreaterThan(UNITS.clubman.defense);
  });
});

/** A homeland land neighbour of a province with no tribe (the capital first). */
function MAP_NEIGHBOUR(id: string, s?: WarState): string {
  const links = MAP.provinces.find((p) => p.id === id)!.links.filter((n) => n.startsWith('h0-')).sort((a, b) => (a === 'h0-capital' ? -1 : b === 'h0-capital' ? 1 : a < b ? -1 : 1));
  return links.find((n) => !s?.tribes[n]) ?? links[0];
}

describe('random war smoke (mini-map)', () => {
  it('random legal moves and wars for a whole game never break the state', async () => {
    const { randomInt } = await import('../src/engine/rng');
    const { submitOrders, resolveRound } = await import('../src/war/engine');
    let s = game(4, 99);
    const rng = { rng: 12345 };
    let guard = 0;
    while (!s.winner && guard++ < 200) {
      for (const p of s.players) {
        p.stock.food = Math.max(p.stock.food, 60);
        p.stock.wood = Math.max(p.stock.wood, 60);
        p.stock.gold = Math.max(p.stock.gold, 30);
        const orders: Order[] = [];
        if (s.round >= 20 && randomInt(rng, 5) === 0) {
          const t = s.players[randomInt(rng, s.players.length)].id;
          if (t !== p.id) orders.push({ type: 'declareWar', target: t });
        }
        if (s.round % 3 === 0 && p.capital && s.provinces[p.capital]?.owner === p.id && p.population > 2) {
          orders.push({ type: 'train', province: p.capital, building: 'campfire', unit: 'clubman', count: 1 });
        }
        const groups = new Map<string, number[]>();
        for (const u of s.units) if (u.owner === p.id && u.readyRound <= s.round) (groups.get(u.at) ?? groups.set(u.at, []).get(u.at)!).push(u.id);
        for (const unitIds of groups.values()) {
          const dest = legalDestinations(s, p.id, unitIds);
          if (dest.length) orders.push({ type: 'move', units: unitIds, to: dest[randomInt(rng, dest.length)] });
        }
        s = submitOrders(s, p.id, orders).state;
      }
      s = resolveRound(s);
      expect(JSON.parse(JSON.stringify(s))).toEqual(s);
      for (const u of s.units) expect(s.provinces[u.at] || MAP.seas.some((z) => z.id === u.at)).toBeTruthy();
    }
    expect(s.winner).not.toBeNull();
    expect(s.stats.battles).toBeGreaterThan(0);
  });
});
