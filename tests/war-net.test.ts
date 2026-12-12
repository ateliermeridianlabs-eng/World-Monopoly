// Online play (P6): 10 simulated clients over the in-memory network. Join, plan, resolve, disconnect, rejoin,
// host takeover, fog never leaks, forged orders refused, snapshot size under the transport cap.
import { describe, expect, it } from 'vitest';
import mini from './fixtures/war-mini-map.json';
import { createMemoryTransportHub, MAX_MESSAGE_BYTES } from '../src/net/transport';
import type { Transport } from '../src/net/transport';
import { CROWN_MAP } from '../src/war/data';
import { viewFor } from '../src/war/engine';
import type { MapDef, Order, ProvinceDef, SeaDef } from '../src/war/types';
import { applyOrders, createRoom, resolve, roundDue, startGame, idleBot } from '../src/war/net/authority';
import { joinBackup, joinBest, splitBackup } from '../src/war/net/backup';
import { parseOrder, parseOrders, parseRoomInfo, parseWarMessage } from '../src/war/net/protocol';
import { hostWarSession, joinWarSession, loadWarHostSave } from '../src/war/net/session';
import type { StorageLike, WarSession } from '../src/war/net/session';

// ---------- a 10-homeland ring built from the 4-homeland fixture's slice 0 ----------

function ringMap(n: number): MapDef {
  const src = mini as unknown as MapDef;
  // Slice 0 references its own index (0), the next slice (1) and the previous one (last index of the fixture).
  const last = src.homelands.length - 1;
  const shift = (i: number) => (id: string) =>
    id.replace(/^(h|gate-|isle-|march-|sea-|r)(\d+)/, (_, pre: string, k: string) => {
      const d = Number(k) === last ? -1 : Number(k);
      return `${pre}${(i + d + n) % n}`;
    });
  const inSlice0 = (id: string) => /^(h0-|gate-0$|isle-0$|march-0-)/.test(id);
  const provinces: ProvinceDef[] = [];
  const seas: SeaDef[] = [];
  const throne = src.provinces.find((p) => p.region === 'throne')!;
  provinces.push({ ...throne, links: Array.from({ length: n }, (_, i) => `gate-${i}`) });
  for (let i = 0; i < n; i++) {
    const f = shift(i);
    for (const p of src.provinces.filter((x) => inSlice0(x.id))) {
      provinces.push({
        ...p, id: f(p.id), name: p.name.replace(/\d+/, String(i)), realm: p.realm ? f(p.realm) : null,
        links: p.links.map((l) => (l === 'throne' ? l : f(l))), coast: p.coast.map(f),
      });
    }
    const z = src.seas.find((s) => s.id === 'sea-0')!;
    seas.push({ ...z, id: f(z.id), name: `Sea ${i}`, links: z.links.map(f), coast: z.coast.map(f) });
  }
  const v0 = src.variantSlots[src.homelands[0]];
  const homelands = Array.from({ length: n }, (_, i) => `r${i}`);
  const variantSlots = Object.fromEntries(homelands.map((r, i) => {
    const f = shift(i);
    return [r, { riverPlains: v0.riverPlains.map(f), gameForest: v0.gameForest.map(f), richOre: v0.richOre.map(f), dens: v0.dens.map(f) }];
  }));
  const gaps = homelands.map((_, i) => src.gaps[0].map(shift(i)));
  return { id: `ring${n}`, name: 'Test Ring', size: src.size, provinces, seas, homelands, variantSlots, gaps };
}

const RING = ringMap(10);

// ---------- harness ----------

function memStorage(): StorageLike {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
}

const tick = () => new Promise<void>((r) => setTimeout(r, 0));
async function until(cond: () => boolean, what: string, ms = 4000) {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error(`timed out waiting for: ${what}`);
    await tick();
  }
}

/** Wraps a transport and records the size of every message it sends. */
function measured(t: Transport, sizes: number[]): Transport {
  return { ...t, selfId: t.selfId, send: (d, to) => { sizes.push(JSON.stringify(d).length); t.send(d, to); } };
}

const ROOM = 'ABCDEFGHJKMN';
const fast = { resolveDelayMs: 1, takeoverTimeoutMs: 500, map: RING };

interface Client { s: WarSession; store: StorageLike; peer: string; t: Transport }

async function setupTen(opts: { timer?: number | null; sizes?: number[] } = {}) {
  const hub = createMemoryTransportHub();
  const hostStore = memStorage();
  const hostT = hub.connect('host-peer');
  const host = hostWarSession({ ...fast, transport: opts.sizes ? measured(hostT, opts.sizes) : hostT, roomCode: ROOM, name: 'Host', storage: hostStore, seed: () => 42 });
  host.setSettings({ timer: opts.timer ?? null });
  const guests: Client[] = [];
  for (let i = 1; i < 10; i++) {
    const store = memStorage();
    const peer = `g${i}-a`;
    const t = hub.connect(peer);
    const s = joinWarSession({ ...fast, transport: t, roomCode: ROOM, name: `P${i}`, storage: store });
    guests.push({ s, store, peer, t });
  }
  await until(() => guests.every((g) => g.s.status === 'connected'), 'guests connect');
  guests.forEach((g, i) => g.s.claimSeat(i + 1));
  await until(() => host.info!.seats.every((s) => s.kind === 'human'), 'all seats claimed');
  host.start();
  await until(() => guests.every((g) => g.s.view?.round === 1), 'everyone sees round 1');
  return { hub, host, hostStore, guests };
}

async function playRound(host: WarSession, clients: WarSession[], orders?: (s: WarSession) => Order[]) {
  const round = host.view!.round;
  for (const c of clients) {
    if (orders) c.submitOrders(orders(c));
    c.setReady(true);
  }
  await until(() => host.view!.round === round + 1, `round ${round} resolves`);
  await until(() => clients.every((c) => c.view?.round === round + 1), `everyone sees round ${round + 1}`);
}

// ---------- tests ----------

describe('war online protocol', () => {
  it('parses every order type and refuses junk without throwing', () => {
    const good: Order[] = [
      { type: 'setLabor', labor: { food: 3, wood: 1 } }, { type: 'setGrowth', on: true }, { type: 'build', province: 'h0-capital', building: 'hut' },
      { type: 'cancelBuild', job: 4 }, { type: 'train', province: 'h0-capital', building: 'barracks', unit: 'clubman', count: 2 },
      { type: 'research', track: 'tools' }, { type: 'startAge', landmark: 'B' }, { type: 'buy', good: 'food', qty: 5 }, { type: 'sell', good: 'wood', qty: 1 },
      { type: 'move', units: [1, 2], to: 'h0-plains-1' }, { type: 'declareWar', target: 'p2' }, { type: 'offerPeace', target: 'p3' },
      { type: 'offerPact', target: 'p4' }, { type: 'offerAlliance', target: 'p5' }, { type: 'leaveAlliance' },
      { type: 'offerDeal', target: 'p6', give: { wood: 5 }, get: { stone: 2 }, pact: true }, { type: 'answer', offer: 3, accept: false },
      { type: 'setCapital', province: 'h0-plains-1' }, { type: 'ready' },
    ];
    for (const o of good) expect(parseOrder(JSON.parse(JSON.stringify(o)))).toEqual(o);
    const bad: unknown[] = [
      null, 5, 'x', [], {}, { type: 'nuke' }, { type: 'build', province: '<img>', building: 'hut' }, { type: 'build', province: 'a', building: 'castle' },
      { type: 'train', province: 'a', building: 'barracks', unit: 'clubman', count: 0 }, { type: 'setLabor', labor: { food: -1 } },
      { type: 'setLabor', labor: { gas: 1 } }, { type: 'move', units: [], to: 'a' }, { type: 'move', units: [1, 1], to: 'a' },
      { type: 'declareWar', target: 'neutral' }, { type: 'offerDeal', target: 'p2', give: { food: 1.5 }, get: {} },
      { type: 'buy', good: 'gold', qty: 1 }, { get type() { throw new Error('boom'); } },
    ];
    for (const o of bad) expect(parseOrder(o)).toBeNull();
    expect(parseOrders(Array(201).fill({ type: 'ready' }))).toBeNull();
    for (const raw of [null, {}, { g: 'war' }, { g: 'war', t: 'hello', v: 1, key: 'short', name: 'x' }, { g: 'war', t: 'state', info: {}, view: null },
      { t: 'orders', round: 1, orders: [] }, { g: 'war', t: 'orders', round: -1, orders: [] }, { g: 'war', t: 'backup', part: { data: '!!' } }]) {
      expect(parseWarMessage(raw)).toBeNull();
    }
    expect(parseWarMessage({ g: 'war', t: 'orders', round: 2, orders: [{ type: 'setGrowth', on: false, extra: 1 }] }))
      .toEqual({ g: 'war', t: 'orders', round: 2, orders: [{ type: 'setGrowth', on: false }] });
  });

  it('splits backups so that one half alone is noise and both halves join back', () => {
    const json = JSON.stringify({ hello: 'world', n: [1, 2, 3], text: 'é'.repeat(50) });
    const [a, b] = splitBackup(json, { hostEpoch: 1, hostId: '0123456789abcdef', rev: 7 }, 0);
    expect(a.data).not.toContain(btoa('hello').slice(0, 4));
    expect(joinBackup(a, b)).toBe(json);
    expect(joinBackup(b, a)).toBe(json);
    const [c] = splitBackup(json, { hostEpoch: 1, hostId: '0123456789abcdef', rev: 8 }, 0);
    expect(joinBackup(c, b)).toBeNull(); // halves of different splits never join
    expect(joinBest([c, a, b])).toBe(json);
    expect(joinBest([a])).toBeNull();
  });

  it('host authority: open seats become bots, closed seats become wild land, stale rounds are refused', () => {
    const room = createRoom('0123456789abcdef', 'Host');
    room.seats[3] = { kind: 'closed', name: '', clientId: null, connected: false, difficulty: 'normal' };
    expect(startGame(room, 1, { map: RING }).ok).toBe(true);
    expect(room.game!.players).toHaveLength(9);
    expect(room.seatPlayer[3]).toBeNull();
    expect(room.seats.filter((s) => s.kind === 'bot')).toHaveLength(8);
    // Seat i always plays homeland i.
    room.seatPlayer.forEach((pid, i) => pid && expect(room.game!.players.find((p) => p.id === pid)!.realm).toBe(`r${i}`));
    expect(applyOrders(room, '0123456789abcdef', 5, []).ok).toBe(false);
    expect(roundDue(room, false)).toBe(false);
    room.game!.ready.p1 = true;
    expect(roundDue(room, false)).toBe(true);
    expect(resolve(room, idleBot).ok).toBe(true);
    expect(room.game!.round).toBe(2);
  });
});

describe('war online play with 10 clients', () => {
  it('10 clients join, play 5 rounds, and every guest only ever gets its own fog-filtered view', async () => {
    const sizes: number[] = [];
    const { host, guests } = await setupTen({ sizes });
    const all = [host, ...guests.map((g) => g.s)];
    expect(new Set(all.map((c) => c.selfPlayer)).size).toBe(10);

    for (let r = 0; r < 5; r++) {
      await playRound(host, all, (c) => [{ type: 'setLabor', labor: { food: 2, wood: 1 } }, { type: 'setGrowth', on: true }]);
      const state = host.hostRoom!.game!;
      for (const g of guests) {
        const pid = g.s.selfPlayer!;
        // The view a guest holds is exactly the engine's fog view for its own seat.
        expect(g.s.view).toEqual(viewFor(state, pid));
        expect(g.s.view!.self.id).toBe(pid);
        // Never another player's private stock or orders, never units it cannot see.
        expect(JSON.stringify(g.s.view)).not.toContain('"stock":{"food"'.repeat(2));
        const ownView = viewFor(state, pid);
        const visible = new Set(Object.entries(ownView.provinces).filter(([, p]) => p.visible).map(([id]) => id).concat(ownView.visibleSeas));
        for (const u of g.s.view!.units) expect(u.owner === pid || visible.has(u.at)).toBe(true);
        const enemiesHidden = state.units.filter((u) => u.owner !== pid && !visible.has(u.at));
        expect(enemiesHidden.length).toBeGreaterThan(0);
        for (const u of enemiesHidden) expect(g.s.view!.units.some((x) => x.id === u.id)).toBe(false);
      }
    }
    expect(host.view!.round).toBe(6);
    // Orders were applied to the right realms.
    const st = host.hostRoom!.game!;
    for (const p of st.players) expect(p.growth).toBe(true);
    // Largest message (a full state message to one seat, or a backup half) fits the transport cap.
    const largest = Math.max(...sizes);
    expect(largest).toBeLessThan(MAX_MESSAGE_BYTES);
    console.log(`largest host message after 5 rounds: ${(largest / 1024).toFixed(1)} KB of ${MAX_MESSAGE_BYTES / 1024} KB`);
  });

  it('a forged order for another seat is refused: orders always go to the sender\'s own seat', async () => {
    const { host, guests, hub } = await setupTen();
    const p2 = host.hostRoom!.game!.players.find((p) => p.id === guests[1].s.selfPlayer)!;
    const before = JSON.stringify(p2);
    // A rogue peer without a seat sends a hello and orders; another seated guest tries to set p2's labor.
    const errors: string[] = [];
    guests[0].s.subscribe((e) => e.orderErrors && errors.push(...e.orderErrors.map((x) => x.error)));
    const rogue = hub.connect('rogue');
    rogue.send({ g: 'war', t: 'hello', v: 1, key: 'ROGUEKEYROGUEKEYROGUE', name: 'Rogue' }, 'host-peer');
    rogue.send({ g: 'war', t: 'orders', round: 1, orders: [{ type: 'setGrowth', on: false }] }, 'host-peer');
    rogue.send({ g: 'war', t: 'ready', round: 1, ready: true }, 'host-peer');
    guests[0].t.send({ g: 'war', t: 'orders', round: 1, orders: [{ type: 'declareWar', target: p2.id }], seat: p2.id, player: p2.id }, 'host-peer');
    // A message that pretends to be from the host is ignored by guests that follow a higher-ranked host.
    rogue.send({ g: 'war', t: 'state', info: { ...host.info!, hostEpoch: 0, hostId: 'ffffffffffffffff', rev: 999 }, view: null });
    await until(() => errors.length > 0, 'declareWar before round 20 refused with an engine reason');
    await tick();
    expect(JSON.stringify(host.hostRoom!.game!.players.find((p) => p.id === p2.id))).toBe(before);
    expect(host.hostRoom!.game!.orders[p2.id] ?? []).toEqual([]);
    expect(host.hostRoom!.game!.ready[p2.id]).toBe(false);
    // The rogue has no seat, so its orders and Ready changed nothing.
    expect(Object.values(host.hostRoom!.game!.ready).filter(Boolean)).toHaveLength(0);
    expect(guests[1].s.info!.hostId).toBe(host.clientId);
  });

  it('a player who disconnects does not block rounds, is botted after 2 missed rounds, and gets the realm back on rejoin', async () => {
    const { hub, host, guests } = await setupTen();
    const leaver = guests[4];
    const pid = leaver.s.selfPlayer!;
    leaver.s.leave();
    await until(() => host.info!.seats[5].connected === false, 'host sees the drop');
    const others = [host, ...guests.filter((g) => g !== leaver).map((g) => g.s)];
    await playRound(host, others);
    expect(host.hostRoom!.game!.players.find((p) => p.id === pid)!.missedRounds).toBe(1);
    expect(host.hostRoom!.game!.players.find((p) => p.id === pid)!.botControlled).toBe(false);
    await playRound(host, others);
    const p = host.hostRoom!.game!.players.find((x) => x.id === pid)!;
    expect(p.botControlled).toBe(true);
    expect(host.info!.seats[5].botControlled).toBe(true);
    expect(host.view!.news.some((n) => n.text.includes('a bot runs their realm'))).toBe(true);
    // Same browser (same stored key), new connection: seat and realm come back.
    const back = joinWarSession({ ...fast, transport: hub.connect('g5-b'), roomCode: ROOM, name: 'P5', storage: leaver.store });
    await until(() => back.view?.me === pid, 'rejoined player sees own realm');
    expect(back.selfSeat).toBe(5);
    const again = host.hostRoom!.game!.players.find((x) => x.id === pid)!;
    expect(again.botControlled).toBe(false);
    expect(again.missedRounds).toBe(0);
    await playRound(host, [...others, back]);
    expect(back.view!.round).toBe(4);
  });

  it('the planning timer resolves the round without waiting for players who are not Ready', async () => {
    const hub = createMemoryTransportHub();
    const host = hostWarSession({ ...fast, transport: hub.connect('h'), roomCode: ROOM, name: 'Host', storage: memStorage(), settings: { timer: 10 } });
    const guest = joinWarSession({ ...fast, transport: hub.connect('g'), roomCode: ROOM, name: 'G', storage: memStorage() });
    await until(() => guest.status === 'connected', 'guest connects');
    guest.claimSeat(1);
    await until(() => host.info!.seats[1].kind === 'human', 'seat claimed');
    host.start();
    await until(() => guest.view?.round === 1, 'started');
    expect(guest.timerEndsAt).not.toBeNull();
    expect(guest.timerEndsAt! - Date.now()).toBeGreaterThan(8000);
    expect(host.waitingFor().sort()).toEqual(['p1', 'p2']);
    host.setReady(true);
    await until(() => guest.waitingFor().length === 1, 'guest sees host ready');
    expect(guest.waitingFor()).toEqual([guest.selfPlayer]);
    // Fire the timer now instead of waiting 10 seconds.
    (host as unknown as { timerExpired(): void }).timerExpired();
    await until(() => guest.view?.round === 2, 'timer resolved the round');
    host.leave();
    guest.leave();
  });

  it('the host leaves mid-game and a guest takes over from the split backup; others follow the new host', async () => {
    const { hub, host, hostStore, guests } = await setupTen();
    const all = [host, ...guests.map((g) => g.s)];
    await playRound(host, all, () => [{ type: 'setGrowth', on: true }]);
    await playRound(host, all);
    const stateBefore = JSON.stringify(host.hostRoom!.game);
    expect(guests.filter((g) => g.s.holdsBackup).length).toBeGreaterThanOrEqual(2);
    // The host's tab closes (not a deliberate leave: its save stays).
    hub.peerIds();
    (host as unknown as { transport: Transport }).transport.leave();
    await until(() => guests.every((g) => g.s.status === 'host-lost'), 'guests notice');
    // A guest without a backup half takes over: it must collect both halves from the others.
    const taker = guests.find((g) => !g.s.holdsBackup) ?? guests[8];
    taker.s.takeOverAsHost();
    await until(() => taker.s.isHost, 'takeover done');
    expect(JSON.stringify(taker.s.hostRoom!.game)).toBe(stateBefore);
    await until(() => guests.every((g) => g.s.status === 'connected' && g.s.info?.hostId === taker.s.clientId), 'others follow the new host');
    expect(taker.s.info!.hostEpoch).toBe(host.info!.hostEpoch + 2);
    // The old host's seat now waits as an away human; the game goes on.
    expect(taker.s.info!.seats[0].connected).toBe(false);
    const rest = guests.map((g) => g.s);
    await playRound(taker.s, rest);
    expect(rest.every((c) => c.view!.round === 4)).toBe(true);
    // The old host reloads: its save resumes at epoch + 1, sees the new host outranks it, and rejoins as a guest.
    const save = loadWarHostSave(hostStore);
    expect(save?.roomCode).toBe(ROOM);
    const reloaded = hostWarSession({ ...fast, transport: hub.connect('host-peer-2'), roomCode: ROOM, name: 'Host', storage: hostStore, resume: save!.room });
    await until(() => reloaded.role === 'guest' && reloaded.view?.me === 'p1', 'old host demotes and gets its seat back');
    expect(taker.s.info!.seats[0].connected).toBe(true);
    await playRound(taker.s, [...rest, reloaded]);
    expect(reloaded.view!.round).toBe(5);
  });

  it('a host reload resumes the game from its browser save and guests follow it', async () => {
    const { hub, host, hostStore, guests } = await setupTen();
    const all = [host, ...guests.map((g) => g.s)];
    await playRound(host, all);
    (host as unknown as { transport: Transport }).transport.leave();
    await until(() => guests.every((g) => g.s.status === 'host-lost'), 'guests notice');
    const save = loadWarHostSave(hostStore)!;
    expect(save.room.game!.round).toBe(2);
    const back = hostWarSession({ ...fast, transport: hub.connect('host-peer-2'), roomCode: ROOM, name: 'Host', storage: hostStore, resume: save.room });
    await until(() => guests.every((g) => g.s.status === 'connected' && g.s.info?.hostEpoch === back.info!.hostEpoch), 'guests follow the resumed host');
    await until(() => back.info!.seats.every((s) => s.connected), 'everyone is back');
    await playRound(back, [back, ...guests.map((g) => g.s)]);
    expect(back.view!.round).toBe(3);
  });

  it('room info stays valid on the wire', async () => {
    const { host } = await setupTen();
    expect(parseRoomInfo(JSON.parse(JSON.stringify(host.info)))).toEqual(host.info);
  });
});

describe.runIf(!!CROWN_MAP && CROWN_MAP.homelands.length === 10)('online play on the real Crown of Ten map', () => {
  it('a 10-seat game starts and the largest view fits the transport cap', () => {
    const room = createRoom('0123456789abcdef', 'Host');
    expect(startGame(room, 7).ok).toBe(true);
    for (let r = 0; r < 5; r++) resolve(room, idleBot);
    const biggest = Math.max(...room.game!.players.map((p) => JSON.stringify(viewFor(room.game!, p.id)).length), JSON.stringify(room).length * 1.34);
    expect(biggest).toBeLessThan(MAX_MESSAGE_BYTES);
  });
});
