// Host authority for online play: pure functions over the Room (lobby seats, start, orders, Ready, missed
// rounds, bot control, round resolution). The session (session.ts) owns the network and timers and calls these.
// Functions mutate the room in place and return a Result; the caller commits (rev + 1, save, broadcast).

import { mapIndex, DEFAULT_MAP_ID } from '../data';
import { createGame, resolveRound, submitOrders, viewFor } from '../engine';
import type { CreateOptions } from '../engine';
import type { Difficulty, MapDef, NewsItem, Order, PlayerSetup, PlayerView, WarState } from '../types';
import { DEFAULT_ONLINE_TIMER, MAX_SEATS, cleanName } from './protocol';
import type { LobbyOp, Room, RoomInfo, RoomSettings, Seat, SeatInfo, SeatKind } from './protocol';

export type Result = { ok: true } | { ok: false; reason: string };
const OK: Result = { ok: true };
const fail = (reason: string): Result => ({ ok: false, reason });

/** Plans one seat's orders from its fog-filtered view (P4 bots). Must not throw; errors are caught anyway. */
export type BotPlanner = (view: PlayerView, state: WarState) => Order[];
/** Fallback until bots are wired in: submit nothing (standing labor orders still run). */
export const idleBot: BotPlanner = () => [];

/** Missed rounds in a row before a human's realm is handed to a bot (spec 13). */
export const MISSED_ROUNDS_TO_BOT = 2;

const emptySeat = (kind: 'open' | 'closed' = 'open'): Seat => ({ kind, name: '', clientId: null, connected: false, difficulty: 'normal' });

export function createRoom(hostId: string, hostName: string, settings: Partial<RoomSettings> = {}): Room {
  const seats = Array.from({ length: MAX_SEATS }, () => emptySeat());
  seats[0] = { kind: 'human', name: cleanName(hostName) ?? 'Host', clientId: hostId, connected: true, difficulty: 'normal' };
  return {
    rev: 0,
    hostEpoch: 0,
    hostId,
    phase: 'lobby',
    seats,
    settings: { pace: settings.pace ?? 'standard', timer: settings.timer === undefined ? DEFAULT_ONLINE_TIMER : settings.timer, tips: settings.tips ?? true },
    seatPlayer: Array(MAX_SEATS).fill(null),
    game: null,
  };
}

export const seatOf = (room: Room, clientId: string): number | null => {
  const i = room.seats.findIndex((s) => s.kind === 'human' && s.clientId === clientId);
  return i < 0 ? null : i;
};

/** Engine player id of this client's seat (started games only). */
export const playerOf = (room: Room, clientId: string): string | null => {
  const i = seatOf(room, clientId);
  return i === null ? null : room.seatPlayer[i];
};

const playerState = (room: Room, pid: string | null) => (pid && room.game ? room.game.players.find((p) => p.id === pid) ?? null : null);

// ---------- lobby ----------

/** A client's lobby change to its own seat. */
export function applyLobbyOp(room: Room, clientId: string, op: LobbyOp, name: string): Result {
  if (op.op === 'name') {
    const i = seatOf(room, clientId);
    if (i === null) return fail('Take a seat first');
    if (room.phase !== 'lobby') {
      // Mid-game renames are allowed for the seat label only; the realm keeps its name in the engine.
      room.seats[i].name = op.name;
      return OK;
    }
    room.seats[i].name = op.name;
    return OK;
  }
  if (room.phase !== 'lobby') return fail('The game has started');
  if (op.op === 'release') {
    const i = seatOf(room, clientId);
    if (i === null) return fail('You are not seated');
    if (clientId === room.hostId) return fail('The host keeps a seat');
    room.seats[i] = emptySeat();
    return OK;
  }
  // claim
  const target = room.seats[op.seat];
  if (!target) return fail('No such seat');
  if (target.kind !== 'open') return fail('That seat is taken');
  const prev = seatOf(room, clientId);
  if (prev !== null) room.seats[prev] = emptySeat();
  room.seats[op.seat] = { kind: 'human', name: cleanName(name) ?? 'Player', clientId, connected: true, difficulty: 'normal' };
  return OK;
}

/** Host: make a seat open, a bot (with difficulty) or closed (wild land), or kick a human back to open. Lobby only. */
export function setSeat(room: Room, seat: number, patch: { kind?: Exclude<SeatKind, 'human'>; difficulty?: Difficulty }): Result {
  if (room.phase !== 'lobby') return fail('The game has started');
  const s = room.seats[seat];
  if (!s) return fail('No such seat');
  if (s.kind === 'human' && s.clientId === room.hostId && patch.kind) return fail('The host keeps a seat');
  if (patch.kind) {
    room.seats[seat] = patch.kind === 'bot'
      ? { kind: 'bot', name: `Bot ${seat + 1}`, clientId: null, connected: false, difficulty: patch.difficulty ?? s.difficulty }
      : emptySeat(patch.kind);
  } else if (patch.difficulty) {
    if (s.kind !== 'bot') return fail('Only bots have a difficulty');
    s.difficulty = patch.difficulty;
  }
  return OK;
}

export function setSettings(room: Room, patch: Partial<RoomSettings>): Result {
  if (room.phase !== 'lobby') return fail('The game has started');
  if (patch.timer !== undefined && patch.timer !== null && !(Number.isInteger(patch.timer) && patch.timer >= 10 && patch.timer <= 3600)) return fail('Bad timer');
  room.settings = { ...room.settings, ...patch };
  return OK;
}

export interface StartOptions {
  /** Map to play (tests use small maps). Default: the generated Crown of Ten. */
  map?: MapDef;
}

/**
 * Starts the game. Open seats become Normal bots; closed seats are left as wild tribal land.
 * Seat i always plays homeland i, so a seat's place on the ring never depends on who else joined.
 */
export function startGame(room: Room, seed: number, opts: StartOptions = {}): Result {
  if (room.phase !== 'lobby') return fail('The game has started');
  const mapId = opts.map?.id ?? DEFAULT_MAP_ID;
  let homelands: string[];
  try {
    homelands = opts.map ? opts.map.homelands : mapIndex(mapId).map.homelands;
  } catch {
    return fail('The map is not ready yet');
  }
  const seatsUsed = room.seats.map((s, i) => ({ s, i })).filter(({ s, i }) => s.kind !== 'closed' && i < homelands.length);
  if (seatsUsed.length < 1) return fail('Open at least one seat');
  if (room.seats.some((s, i) => s.kind !== 'closed' && i >= homelands.length)) return fail(`This map has room for ${homelands.length} players`);
  const setup: PlayerSetup[] = seatsUsed.map(({ s, i }) => ({
    name: s.kind === 'human' ? s.name : s.kind === 'bot' ? s.name : `Bot ${i + 1}`,
    kind: s.kind === 'human' ? 'human' : 'bot',
    difficulty: s.difficulty,
    realm: homelands[i],
  }));
  let game: WarState;
  try {
    const options: CreateOptions = { pace: room.settings.pace, timer: room.settings.timer, tips: room.settings.tips, openLands: seatsUsed.length < homelands.length };
    if (opts.map) options.map = opts.map;
    game = createGame(setup, seed, options);
  } catch (e) {
    return fail(e instanceof Error ? e.message : 'Could not start the game');
  }
  room.seatPlayer = Array(MAX_SEATS).fill(null);
  seatsUsed.forEach(({ s, i }, k) => {
    room.seatPlayer[i] = game.players[k].id;
    if (s.kind === 'open') room.seats[i] = { kind: 'bot', name: `Bot ${i + 1}`, clientId: null, connected: false, difficulty: 'normal' };
  });
  room.game = game;
  room.phase = game.winner ? 'over' : 'playing';
  return OK;
}

// ---------- presence ----------

/**
 * Marks a human's connection. A returning player gets their realm back from the bot at once
 * (spec 13: "players who drop are botted and get their seat back on rejoin").
 */
export function setConnected(room: Room, clientId: string, connected: boolean): Result {
  const i = seatOf(room, clientId);
  if (i === null) return fail('Not seated');
  const s = room.seats[i];
  if (s.connected === connected) return fail('No change');
  s.connected = connected;
  const p = playerState(room, room.seatPlayer[i]);
  if (connected && p) {
    p.botControlled = false;
    p.missedRounds = 0;
  }
  return OK;
}

/** Everyone but the host is marked away (a new host only knows who is here after their hello). */
export function resetPresence(room: Room) {
  for (const s of room.seats) if (s.kind === 'human') s.connected = s.clientId === room.hostId;
}

/** Host: hand a human's realm to a bot now (an away player and no timer). They get it back by acting or rejoining. */
export function botSeat(room: Room, seat: number): Result {
  const p = playerState(room, room.seatPlayer[seat]);
  if (room.phase !== 'playing' || !p) return fail('No game running');
  if (room.seats[seat].kind !== 'human') return fail('Only human seats');
  if (p.botControlled) return fail('Already run by a bot');
  p.botControlled = true;
  return OK;
}

// ---------- planning ----------

function activePlayer(room: Room, clientId: string): { pid: string; game: WarState } | Result {
  if (room.phase !== 'playing' || !room.game) return fail('No game running');
  const pid = playerOf(room, clientId);
  if (!pid) return fail('You are watching, not playing');
  return { pid, game: room.game };
}

/** A player's orders for this round (replaces earlier ones). Acting takes a botted realm back. */
export function applyOrders(room: Room, clientId: string, round: number, orders: Order[]): Result & { errors?: { index: number; error: string }[] } {
  const a = activePlayer(room, clientId);
  if ('ok' in a) return a;
  if (round !== a.game.round) return fail('That round is over');
  let res;
  try {
    res = submitOrders(a.game, a.pid, orders);
  } catch {
    return fail('The orders could not be read');
  }
  const wasReady = !!a.game.ready[a.pid];
  room.game = res.state;
  room.game.ready[a.pid] = wasReady || !!res.state.ready[a.pid];
  reclaim(room.game, a.pid);
  return { ok: true, errors: res.errors.map((e) => ({ index: e.index, error: e.error })) };
}

export function setReady(room: Room, clientId: string, round: number, ready: boolean): Result {
  const a = activePlayer(room, clientId);
  if ('ok' in a) return a;
  if (round !== a.game.round) return fail('That round is over');
  a.game.ready[a.pid] = ready;
  reclaim(a.game, a.pid);
  return OK;
}

function reclaim(game: WarState, pid: string) {
  const p = game.players.find((x) => x.id === pid);
  if (p) {
    p.botControlled = false;
    p.missedRounds = 0;
  }
}

/** Human players the round waits for: seated, connected and not run by a bot. */
export function waitingFor(room: Room): string[] {
  const g = room.game;
  if (room.phase !== 'playing' || !g) return [];
  const out: string[] = [];
  room.seats.forEach((s, i) => {
    const p = playerState(room, room.seatPlayer[i]);
    if (s.kind === 'human' && s.connected && p && !p.botControlled && !g.ready[p.id]) out.push(p.id);
  });
  return out;
}

/** Resolve now? Every needed human pressed Ready, or the timer ran out. */
export function roundDue(room: Room, timerExpired: boolean): boolean {
  return room.phase === 'playing' && !!room.game && !room.game.winner && (timerExpired || waitingFor(room).length === 0);
}

/**
 * Resolves the round: bots and botted realms plan, humans who did not press Ready count a missed round
 * (two in a row hands the realm to a bot), then the engine resolves.
 */
export function resolve(room: Room, planner: BotPlanner): Result {
  if (room.phase !== 'playing' || !room.game) return fail('No game running');
  let g = room.game;
  const news: NewsItem[] = [];
  room.seats.forEach((s, i) => {
    const p = g.players.find((x) => x.id === room.seatPlayer[i]);
    if (!p || s.kind !== 'human' || p.botControlled) return;
    if (g.ready[p.id]) p.missedRounds = 0;
    else if (++p.missedRounds >= MISSED_ROUNDS_TO_BOT) {
      p.botControlled = true;
      news.push({ round: g.round, kind: 'info', text: `${p.name} is away: a bot runs their realm until they return.`, players: [p.id] });
    }
  });
  for (const p of g.players) {
    if (p.kind !== 'bot' && !p.botControlled) continue;
    let orders: Order[] = [];
    try {
      orders = planner(viewFor(g, p.id), g) ?? [];
    } catch {
      orders = [];
    }
    try {
      g = submitOrders(g, p.id, Array.isArray(orders) ? orders : []).state;
    } catch {
      /* a bad bot plan never stops the game */
    }
  }
  g.news = [...g.news, ...news];
  room.game = resolveRound(g);
  if (room.game.winner) room.phase = 'over';
  return OK;
}

// ---------- what guests see ----------

export function roomInfo(room: Room, remainingMs: number | null): RoomInfo {
  const g = room.game;
  const seats: SeatInfo[] = room.seats.map((s, i) => {
    const p = playerState(room, room.seatPlayer[i]);
    return {
      ...s,
      player: room.seatPlayer[i],
      ready: !!(p && g?.ready[p.id]),
      botControlled: !!p?.botControlled,
      missedRounds: p?.missedRounds ?? 0,
    };
  });
  return {
    rev: room.rev,
    hostEpoch: room.hostEpoch,
    hostId: room.hostId,
    phase: room.phase,
    seats,
    settings: { ...room.settings },
    round: g?.round ?? 0,
    remainingMs: room.phase === 'playing' ? remainingMs : null,
  };
}

/** The view for one client: its own seat's fog-filtered view, or null (lobby, spectator). */
export function viewForClient(room: Room, clientId: string): PlayerView | null {
  const pid = playerOf(room, clientId);
  return pid && room.game ? viewFor(room.game, pid) : null;
}
