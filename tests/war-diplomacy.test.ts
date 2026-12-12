import { describe, expect, it } from 'vitest';
import { WAR } from '../src/war/data';
import { resolveRound, submitOrders, validateOrder, viewFor } from '../src/war/engine';
import { allianceOf, hasPact, isAtWar, isTraitor } from '../src/war/engine/diplomacy';
import { computeLeader, dominationNeeded } from '../src/war/engine/victory';
import type { WarState } from '../src/war/types';
import { game, ids, me, newsText, own, play, put, setRound, war } from './war-helpers';

const at20 = (n = 4) => {
  const s = game(n);
  setRound(s, 20);
  for (const p of s.players) p.stock.food = 500;
  return s;
};
const offerTo = (s: WarState, to: string) => s.diplomacy.offers.find((o) => o.to === to)!;

describe('protection (spec 12)', () => {
  it('no war before round 20, no deals before round 20', () => {
    const s = game(2);
    setRound(s, 19);
    expect(validateOrder(s, 'p1', { type: 'declareWar', target: 'p2' })).toMatch(/No wars before round 20/);
    expect(validateOrder(s, 'p1', { type: 'offerDeal', target: 'p2', give: { wood: 5 }, get: { food: 5 } })).toMatch(/Deals open/);
    setRound(s, 20);
    expect(validateOrder(s, 'p1', { type: 'declareWar', target: 'p2' })).toBeNull();
  });

  it('a war declaration takes effect after one round of warning', () => {
    let s = at20(2);
    own(s, 'march-0-b');
    own(s, 'march-0-c', 'p2');
    const army = put(s, 'p1', 'clubman', 'march-0-b', 3);
    expect(validateOrder(s, 'p1', { type: 'move', units: ids(army), to: 'march-0-c' })).toMatch(/not at war/);
    s = play(s, { p1: [{ type: 'declareWar', target: 'p2' }] });
    expect(isAtWar(s, 'p1', 'p2')).toBe(false);
    expect(newsText(s)).toMatch(/declared war on P2/);
    // Planning in round 21 may already target P2 (the war starts at the top of this resolution).
    expect(validateOrder(s, 'p1', { type: 'move', units: ids(army), to: 'march-0-c' })).toBeNull();
    s = play(s, { p1: [{ type: 'move', units: ids(army), to: 'march-0-c' }] });
    expect(isAtWar(s, 'p1', 'p2')).toBe(true);
    expect(s.reports.p1.battles).toHaveLength(1);
  });
});

describe('peace and pacts', () => {
  it('peace needs both sides and blocks a new war for 5 rounds', () => {
    let s = at20(2);
    war(s, 'p1', 'p2');
    s = play(s, { p1: [{ type: 'offerPeace', target: 'p2' }] });
    s = play(s, { p2: [{ type: 'answer', offer: offerTo(s, 'p2').id, accept: true }] });
    expect(isAtWar(s, 'p1', 'p2')).toBe(false);
    expect(validateOrder(s, 'p1', { type: 'declareWar', target: 'p2' })).toMatch(/peace recently/);
    setRound(s, s.round + WAR.diplomacy.peaceCooldown);
    expect(validateOrder(s, 'p1', { type: 'declareWar', target: 'p2' })).toBeNull();
  });

  it('breaking a pact makes a Traitor: -1 defense, no pacts for 10 rounds', () => {
    let s = at20(3);
    s = play(s, { p1: [{ type: 'offerPact', target: 'p2' }] });
    s = play(s, { p2: [{ type: 'answer', offer: offerTo(s, 'p2').id, accept: true }] });
    expect(hasPact(s, 'p1', 'p2')).toBe(true);
    s = play(s, { p1: [{ type: 'declareWar', target: 'p2' }] });
    s = play(s);
    expect(isAtWar(s, 'p1', 'p2')).toBe(true);
    expect(hasPact(s, 'p1', 'p2')).toBe(false);
    expect(isTraitor(s, 'p1')).toBe(true);
    expect(newsText(s)).toMatch(/Traitor/);
    expect(viewFor(s, 'p3').players.find((p) => p.id === 'p1')!.traitor).toBe(true);
    expect(validateOrder(s, 'p1', { type: 'offerPact', target: 'p3' })).toMatch(/Traitor/);
    setRound(s, s.round + WAR.diplomacy.noPactRounds);
    expect(validateOrder(s, 'p1', { type: 'offerPact', target: 'p3' })).toBeNull();
  });

  it('offers expire when not answered', () => {
    let s = at20(2);
    s = play(s, { p1: [{ type: 'offerPact', target: 'p2' }] });
    expect(s.diplomacy.offers).toHaveLength(1);
    s = play(s);
    s = play(s);
    expect(s.diplomacy.offers).toHaveLength(0);
  });

  it('accepted deals still settle (with an attached pact)', () => {
    let s = at20(2);
    me(s).stock.wood = 50;
    me(s, 'p2').stock.stone = 50;
    s = play(s, { p1: [{ type: 'offerDeal', target: 'p2', give: { wood: 20 }, get: { stone: 10 }, pact: true }] });
    const wood2 = me(s, 'p2').stock.wood;
    s = play(s, { p2: [{ type: 'answer', offer: offerTo(s, 'p2').id, accept: true }] });
    expect(me(s, 'p2').stock.wood).toBeGreaterThanOrEqual(wood2 + 20 - 5);
    expect(hasPact(s, 'p1', 'p2')).toBe(true);
  });
});

describe('alliances (cap 3)', () => {
  it('forms, grows to 3, refuses a 4th, shares passage and supply', () => {
    let s = at20(4);
    s = play(s, { p1: [{ type: 'offerAlliance', target: 'p2' }] });
    s = play(s, { p2: [{ type: 'answer', offer: offerTo(s, 'p2').id, accept: true }] });
    expect(allianceOf(s, 'p1')!.members.sort()).toEqual(['p1', 'p2']);
    s = play(s, { p1: [{ type: 'offerAlliance', target: 'p3' }] });
    s = play(s, { p3: [{ type: 'answer', offer: offerTo(s, 'p3').id, accept: true }] });
    expect(allianceOf(s, 'p1')!.members).toHaveLength(3);
    expect(validateOrder(s, 'p1', { type: 'offerAlliance', target: 'p4' })).toMatch(/at most 3/);
    expect(validateOrder(s, 'p4', { type: 'offerAlliance', target: 'p2' })).toMatch(/at most 3/);
    // Passage into an ally's province.
    own(s, 'march-0-b');
    own(s, 'march-0-c', 'p2');
    const [u] = put(s, 'p1', 'clubman', 'march-0-b');
    expect(validateOrder(s, 'p1', { type: 'move', units: [u.id], to: 'march-0-c' })).toBeNull();
    s = play(s, { p1: [{ type: 'move', units: [u.id], to: 'march-0-c' }] });
    expect(s.units.find((x) => x.id === u.id)!.at).toBe('march-0-c');
    expect(s.provinces['march-0-c'].owner).toBe('p2');
  });

  it('turning on an ally is a betrayal and leaving takes a round', () => {
    let s = at20(3);
    s = play(s, { p1: [{ type: 'offerAlliance', target: 'p2' }] });
    s = play(s, { p2: [{ type: 'answer', offer: offerTo(s, 'p2').id, accept: true }] });
    s = play(s, { p1: [{ type: 'declareWar', target: 'p2' }] });
    s = play(s);
    expect(allianceOf(s, 'p1')).toBeNull();
    expect(isTraitor(s, 'p1')).toBe(true);
    s = play(s, { p2: [{ type: 'offerAlliance', target: 'p3' }] });
    s = play(s, { p3: [{ type: 'answer', offer: offerTo(s, 'p3').id, accept: true }] });
    s = play(s, { p3: [{ type: 'leaveAlliance' }] });
    expect(allianceOf(s, 'p3')).not.toBeNull();
    s = play(s);
    expect(allianceOf(s, 'p3')).toBeNull();
  });
});

describe('victory (spec 14)', () => {
  const takeCrown = (s: WarState, pid: string, gates: number) => {
    own(s, 'throne', pid);
    for (let g = 0; g < gates; g++) own(s, `gate-${g}`, pid);
  };

  it('Throne: 3 rounds in a row; the streak resets when a gate is lost', () => {
    let s = at20(2);
    takeCrown(s, 'p1', 4);
    s = play(s);
    s = play(s);
    expect(s.victory.throne).toEqual({ holders: ['p1'], streak: 2 });
    own(s, 'gate-3', 'p2');
    s = play(s);
    expect(s.victory.throne.streak).toBe(0);
    own(s, 'gate-3', 'p1');
    s = play(s);
    s = play(s);
    expect(s.winner).toBeNull();
    s = play(s);
    expect(s.winner).toMatchObject({ players: ['p1'], reason: 'throne' });
    expect(resolveRound(s).round).toBe(s.round); // nothing happens after the end
  });

  it('Throne needs only 2 rounds in the Reckoning', () => {
    let s = at20(2);
    setRound(s, 80);
    takeCrown(s, 'p2', 4);
    s = play(s);
    s = play(s);
    expect(s.winner).toMatchObject({ players: ['p2'], reason: 'throne' });
  });

  it('an alliance shares a Throne win only once it is 5 rounds old', () => {
    let s = at20(3);
    s = play(s, { p1: [{ type: 'offerAlliance', target: 'p2' }] });
    s = play(s, { p2: [{ type: 'answer', offer: offerTo(s, 'p2').id, accept: true }] });
    own(s, 'throne', 'p1');
    own(s, 'gate-0', 'p1');
    own(s, 'gate-1', 'p1');
    own(s, 'gate-2', 'p2');
    own(s, 'gate-3', 'p2');
    for (let i = 0; i < 4 && !s.winner; i++) s = play(s);
    expect(s.winner).toBeNull();
    for (let i = 0; i < 4 && !s.winner; i++) s = play(s);
    expect(s.winner).toMatchObject({ players: ['p1', 'p2'], reason: 'throne' });
  });

  it('Domination: 30 percent of all land for 3 rounds', () => {
    let s = at20(2);
    const need = dominationNeeded(s, false);
    const wild = Object.keys(s.provinces).filter((id) => s.provinces[id].owner === 'neutral' && !id.startsWith('gate') && id !== 'throne');
    for (const id of wild.slice(0, need)) own(s, id, 'p2');
    for (const p of s.players) p.stock.gold = 1000;
    s = play(s);
    s = play(s);
    expect(s.winner).toBeNull();
    s = play(s);
    expect(s.winner).toMatchObject({ players: ['p2'], reason: 'domination' });
  });

  it('the Leader mark goes to the top score holding 20 percent of land', () => {
    const s = at20(2);
    expect(computeLeader(s)).toBeNull();
    const wild = Object.keys(s.provinces).filter((id) => s.provinces[id].owner === 'neutral');
    for (const id of wild.slice(0, 16)) own(s, id, 'p2');
    s.players[1].score = 500;
    expect(computeLeader(s)).toBe('p2');
  });

  it('the game always ends by the last round (the Reckoning)', () => {
    let s = game(3);
    for (const p of s.players) p.growth = false;
    let guard = 0;
    while (!s.winner && guard++ < 200) {
      for (const p of s.players) p.stock.food = Math.max(p.stock.food, 100);
      s = resolveRound(s);
    }
    expect(s.winner).toMatchObject({ reason: 'reckoning', round: s.roundLimit });
    expect(s.round).toBe(s.roundLimit);
    expect(newsText(s)).toMatch(/The Reckoning/);
  });
});

describe('Rebels (no elimination)', () => {
  it('a player with no provinces becomes a Rebel band, then refounds with a campfire', () => {
    let s = at20(2);
    setRound(s, 31);
    war(s, 'p1', 'p2');
    // P2 holds only its capital, undefended.
    for (const id of Object.keys(s.provinces)) if (s.provinces[id].owner === 'p2') s.provinces[id].owner = 'neutral';
    const cap2 = me(s, 'p2').homeCapital;
    s.provinces[cap2].owner = 'p2';
    s.units = s.units.filter((u) => u.owner !== 'p2');
    own(s, 'h1-plains-2');
    const army = put(s, 'p1', 'infantry', 'h1-plains-2', 3);
    s = play(s, { p1: [{ type: 'move', units: ids(army), to: cap2 }] });
    const p2 = me(s, 'p2');
    expect(p2.rebel).toBe(true);
    expect(p2.rebelTarget).toBe('p1');
    expect(isAtWar(s, 'p1', 'p2')).toBe(true);
    const band = s.units.filter((u) => u.owner === 'p2');
    expect(band.filter((u) => u.type === 'chief')).toHaveLength(1);
    expect(band.filter((u) => u.type !== 'chief')).toHaveLength(WAR.rebels.bandUnits);
    expect(newsText(s)).toMatch(/Rebel/);
    // The band stands on wild land: the claim step takes it next round, then a campfire refounds.
    s = play(s);
    const spot = band[0].at;
    expect(s.provinces[spot].owner).toBe('p2');
    const r = submitOrders(s, 'p2', [{ type: 'build', province: spot, building: 'campfire' }]);
    expect(r.errors).toEqual([]);
    s = resolveRound(r.state);
    expect(me(s, 'p2').rebel).toBe(false);
    expect(me(s, 'p2').capital).toBe(spot);
  });

  it('a wiped-out band returns after 5 rounds', () => {
    let s = at20(2);
    const p2 = me(s, 'p2');
    p2.rebel = true;
    p2.capital = null;
    for (const id of Object.keys(s.provinces)) if (s.provinces[id].owner === 'p2') s.provinces[id].owner = 'neutral';
    s.units = s.units.filter((u) => u.owner !== 'p2');
    s = play(s);
    expect(s.units.filter((u) => u.owner === 'p2')).toHaveLength(0);
    for (let i = 0; i < WAR.rebels.respawnRounds; i++) s = play(s);
    expect(s.units.filter((u) => u.owner === 'p2').length).toBe(1 + WAR.rebels.bandUnits);
  });
});
