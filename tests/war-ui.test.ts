// UI logic that does not need a browser: the view-to-state rebuild, order merging, labor presets, LocalController.
import { describe, expect, it } from 'vitest';
import miniMap from './fixtures/war-mini-map.json';
import { normalizeMap } from '../src/war/data';
import { allocateLabor, command, createGame, productionPreview, storageCap, viewFor } from '../src/war/engine';
import type { MapDef, Order } from '../src/war/types';
import { stateFromView } from '../src/war/ui/viewstate';
import { mergeOrder } from '../src/war/ui/helpers';
import { scalePreset } from '../src/war/ui/game';
import { LocalController, placeholderBot } from '../src/war/ui/local';

const map = normalizeMap(miniMap, 'mini-ui') as MapDef;
const setup = [
  { name: 'Ana', kind: 'human' as const },
  { name: 'Bo', kind: 'human' as const },
  { name: 'Bot', kind: 'bot' as const },
];

describe('stateFromView', () => {
  it('gives the same previews for the viewer as the full state', () => {
    const s = createGame(setup, 7, { map });
    const vs = stateFromView(viewFor(s, 'p1'));
    expect(productionPreview(vs, 'p1')).toEqual(productionPreview(s, 'p1'));
    expect(allocateLabor(vs, 'p1')).toEqual(allocateLabor(s, 'p1'));
    expect(storageCap(vs, 'p1', 'food')).toBe(storageCap(s, 'p1', 'food'));
    expect(command(vs, 'p1')).toBe(command(s, 'p1'));
  });
  it('does not leak hidden stock of other players', () => {
    const s = createGame(setup, 7, { map });
    const vs = stateFromView(viewFor(s, 'p1'));
    expect(vs.players.find((p) => p.id === 'p2')!.stock.food).toBe(0);
  });
});

describe('mergeOrder', () => {
  it('keeps one labor plan and one move per unit', () => {
    let list: Order[] = [];
    list = mergeOrder(list, { type: 'setLabor', labor: { food: 2 } });
    list = mergeOrder(list, { type: 'setLabor', labor: { food: 3 } });
    list = mergeOrder(list, { type: 'move', units: [1, 2], to: 'a' });
    list = mergeOrder(list, { type: 'move', units: [2], to: 'b' });
    list = mergeOrder(list, { type: 'build', province: 'x', building: 'hut' });
    list = mergeOrder(list, { type: 'build', province: 'x', building: 'hut' });
    expect(list.filter((o) => o.type === 'setLabor')).toEqual([{ type: 'setLabor', labor: { food: 3 } }]);
    expect(list.filter((o) => o.type === 'move')).toEqual([{ type: 'move', units: [2], to: 'b' }]);
    expect(list.filter((o) => o.type === 'build')).toHaveLength(2);
  });
});

describe('scalePreset', () => {
  it('assigns every survivor to an unlocked resource', () => {
    const plan = scalePreset({ food: 4, wood: 3, stone: 2, metal: 2, gold: 1, oil: 1, rare: 1 }, 7, 1);
    expect(Object.values(plan).reduce((a, b) => a + (b ?? 0), 0)).toBe(7);
    expect(plan.metal).toBe(0);
    expect(plan.food).toBeGreaterThanOrEqual(plan.wood!);
  });
});

describe('LocalController', () => {
  it('runs hot-seat rounds: pass, plan, ready for each human, then resolve', () => {
    const c = new LocalController(createGame(setup, 3, { map }));
    c.resolveDelay = 0;
    expect(c.phase).toBe('pass');
    expect(c.seat).toBe('p1');
    c.takeSeat();
    expect(c.phase).toBe('planning');
    const fb = c.submit([{ type: 'setLabor', labor: { food: 3 } }, { type: 'build', province: 'nowhere', building: 'hut' }]);
    expect(fb.accepted).toHaveLength(1);
    expect(fb.errors).toHaveLength(1);
    expect(c.waitingFor()).toEqual(['p1', 'p2']);
    c.ready();
    expect(c.phase).toBe('pass');
    expect(c.seat).toBe('p2');
    c.takeSeat();
    c.ready();
    expect(c.view()!.round).toBe(2);
    expect(c.seat).toBe('p1');
    expect(c.fullState().players[0].labor.food).toBe(3);
  });
  it('placeholder bot orders are all valid and a game with bots advances', () => {
    const s = createGame([{ name: 'A', kind: 'bot' }, { name: 'B', kind: 'bot' }, { name: 'H', kind: 'human' }], 5, { map });
    expect(placeholderBot(s, 'p1').length).toBeGreaterThan(0);
    const c = new LocalController(s);
    c.resolveDelay = 0;
    for (let r = 0; r < 6; r++) c.ready();
    expect(c.view()!.round).toBe(7);
  });
});
