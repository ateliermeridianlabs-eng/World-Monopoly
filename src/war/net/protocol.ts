// Wire protocol for online World Civilizations. Every inbound message is untrusted (anyone with the room
// code can send anything), so each parser returns a fresh, cleaned object or null and never throws.
// The host is the authority: guests send orders, the host runs the engine and sends each seat only its own
// fog-filtered PlayerView (engine viewFor), so fog cannot be read from the network.

import { BUILDING_TYPES, GOODS, PACES, RESOURCES, TECH_TRACKS, UNIT_TYPES } from '../data';
import type { Cost, Difficulty, Order, PaceId, PlayerView, WarState } from '../types';

/** Bumped when the wire format changes; a host refuses guests with another version. */
export const WAR_PROTOCOL_VERSION = 1;
/** Tags every war message so a stray Monopoly peer on the same room code is ignored. */
export const GAME_TAG = 'war';
/** The Crown of Ten has 10 homelands. */
export const MAX_SEATS = 10;
export const NAME_MAX = 16;
/** Planning timer choices in seconds (spec 0.2); null = no timer. Online default 75. */
export const TIMER_CHOICES = [45, 75, 120] as const;
export const DEFAULT_ONLINE_TIMER = 75;
/** Most orders one player may queue in a round. */
export const MAX_ORDERS = 200;

// ---------- room (the host's full state; persisted by the host, split into backup shares for takeover) ----------

/**
 * - `open`: free for a human to claim; becomes a bot at start.
 * - `human`: a person (clientId set).
 * - `bot`: a bot with a difficulty.
 * - `closed`: no player; the homeland is wild tribal land (spec "Open lands").
 */
export type SeatKind = 'open' | 'human' | 'bot' | 'closed';

export interface Seat {
  kind: SeatKind;
  /** '' for open and closed seats. */
  name: string;
  /** Public id of the human owning the seat, else null. Kept when the seat is botted so the owner gets it back. */
  clientId: string | null;
  /** Human: a live connection to the host (the host's own seat is always true). Others: false. */
  connected: boolean;
  difficulty: Difficulty;
}

export interface RoomSettings {
  pace: PaceId;
  /** Seconds per planning phase, or null for no timer. */
  timer: number | null;
  /** Show round 1 to 3 tips. */
  tips: boolean;
}

export type RoomPhase = 'lobby' | 'playing' | 'over';

export interface Room {
  /** Increases with every change made by the same host. */
  rev: number;
  /** +1 when a host resumes from its save, +2 when a guest takes over. The highest epoch is the real host. */
  hostEpoch: number;
  /** clientId of the host that produced this room; breaks ties between equal epochs (lowest wins). */
  hostId: string;
  phase: RoomPhase;
  seats: Seat[];
  settings: RoomSettings;
  /** Engine player id per seat once started (null for closed seats). */
  seatPlayer: (string | null)[];
  game: WarState | null;
}

// ---------- what guests see ----------

export interface SeatInfo extends Seat {
  /** Engine player id once started. */
  player: string | null;
  ready: boolean;
  botControlled: boolean;
  missedRounds: number;
}

/** Public room info sent to everyone with every update. Never contains the game state. */
export interface RoomInfo {
  rev: number;
  hostEpoch: number;
  hostId: string;
  phase: RoomPhase;
  seats: SeatInfo[];
  settings: RoomSettings;
  round: number;
  /** Milliseconds left in this planning phase when the host sent this, or null (no timer, lobby, game over). */
  remainingMs: number | null;
}

// ---------- messages ----------

/** Lobby changes a client may make to its own seat. */
export type LobbyOp = { op: 'claim'; seat: number } | { op: 'release' } | { op: 'name'; name: string };

export type GuestMessage =
  /** First message to a host. `key` is private; the host derives the public clientId from it. */
  | { g: 'war'; t: 'hello'; v: number; key: string; name: string }
  | { g: 'war'; t: 'lobby'; op: LobbyOp }
  /** Replace this seat's orders for `round`. */
  | { g: 'war'; t: 'orders'; round: number; orders: Order[] }
  | { g: 'war'; t: 'ready'; round: number; ready: boolean };

export type HostMessage =
  /** Room info plus the receiver's own fog-filtered view (null in the lobby and for spectators). */
  | { g: 'war'; t: 'state'; info: RoomInfo; view: PlayerView | null }
  /** The host refused the sender's last action. */
  | { g: 'war'; t: 'reject'; reason: string }
  /** Per-order errors for the sender's last orders message (engine reasons). */
  | { g: 'war'; t: 'orderErrors'; round: number; errors: { index: number; error: string }[] };

/** Takeover backup: one half of a 2-of-2 XOR split of the room. Neither half alone reveals anything. */
export interface BackupPart {
  hostEpoch: number;
  hostId: string;
  rev: number;
  /** Which holder pair (two independent splits, so one pair dropping out still leaves a backup). */
  pair: number;
  part: 0 | 1;
  /** Checksum of the joined plaintext. */
  sum: string;
  /** base64 bytes. */
  data: string;
}

export type BackupMessage =
  | { g: 'war'; t: 'backup'; part: BackupPart }
  /** A guest that wants to take over asks every peer for the parts it holds. */
  | { g: 'war'; t: 'backupRequest' }
  | { g: 'war'; t: 'backupReply'; part: BackupPart };

export type WarMessage = GuestMessage | HostMessage | BackupMessage;

// ---------- validation helpers ----------

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isInt = (v: unknown, min: number, max: number): v is number => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
const isBool = (v: unknown): v is boolean => typeof v === 'boolean';
const BIG = 1_000_000_000;
const CONTROL = /[\u0000-\u001f\u007f]/;
const KEY_RE = /^[A-Za-z0-9]{16,64}$/;
export const CLIENT_ID_RE = /^[0-9a-f]{16}$/;
/** Province, sea zone and other map ids. */
const PLACE_RE = /^[A-Za-z0-9_.-]{1,64}$/;
const PLAYER_RE = /^p\d{1,2}$/;
const B64_RE = /^[A-Za-z0-9+/]*={0,2}$/;
const MAX_TEXT = 2000;

const isPlace = (v: unknown): v is string => typeof v === 'string' && PLACE_RE.test(v);
const isPlayer = (v: unknown): v is string => typeof v === 'string' && PLAYER_RE.test(v);
const oneOf = <T extends string>(list: readonly T[], v: unknown): v is T => typeof v === 'string' && (list as readonly string[]).includes(v);
const DIFFICULTIES = ['easy', 'normal', 'hard'] as const;
const PACE_IDS = Object.keys(PACES) as PaceId[];

/** Trims a display name; null when empty, too long or containing control characters. */
export function cleanName(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const name = v.trim();
  return name.length > 0 && name.length <= NAME_MAX && !CONTROL.test(name) ? name : null;
}

function parseCost(v: unknown): Cost | null {
  if (!isObj(v)) return null;
  const out: Cost = {};
  for (const [k, x] of Object.entries(v)) {
    if (!oneOf(RESOURCES, k) || !isInt(x, 0, BIG)) return null;
    if (x > 0) out[k] = x;
  }
  return out;
}

/** One order from the wire, cleaned (unknown fields dropped), or null. Game legality is the engine's job. */
export function parseOrder(v: unknown): Order | null {
  try {
    return parseOrderUnsafe(v);
  } catch {
    return null;
  }
}

function parseOrderUnsafe(v: unknown): Order | null {
  if (!isObj(v)) return null;
  switch (v.type) {
    case 'setLabor': {
      const labor = parseCost(v.labor);
      return labor ? { type: 'setLabor', labor } : null;
    }
    case 'setGrowth':
      return isBool(v.on) ? { type: 'setGrowth', on: v.on } : null;
    case 'build':
      return isPlace(v.province) && oneOf(BUILDING_TYPES, v.building) ? { type: 'build', province: v.province, building: v.building } : null;
    case 'cancelBuild':
      return isInt(v.job, 0, BIG) ? { type: 'cancelBuild', job: v.job } : null;
    case 'train': {
      if (!isPlace(v.province) || !oneOf(BUILDING_TYPES, v.building) || !oneOf(UNIT_TYPES, v.unit) || !isInt(v.count, 1, 100)) return null;
      if (v.zone !== undefined && !isPlace(v.zone)) return null;
      const o: Order = { type: 'train', province: v.province, building: v.building, unit: v.unit, count: v.count };
      if (v.zone !== undefined) o.zone = v.zone as string;
      return o;
    }
    case 'research':
      return oneOf(TECH_TRACKS, v.track) ? { type: 'research', track: v.track } : null;
    case 'startAge':
      return v.landmark === 'A' || v.landmark === 'B' ? { type: 'startAge', landmark: v.landmark } : null;
    case 'buy':
    case 'sell':
      return oneOf(GOODS, v.good) && isInt(v.qty, 1, BIG) ? { type: v.type, good: v.good, qty: v.qty } : null;
    case 'move': {
      const { units, to, path } = v;
      if (!Array.isArray(units) || units.length < 1 || units.length > 200 || !units.every((u) => isInt(u, 0, BIG))) return null;
      if (new Set(units).size !== units.length || !isPlace(to)) return null;
      if (path !== undefined && (!Array.isArray(path) || path.length > 64 || !path.every(isPlace))) return null;
      const o: Order = { type: 'move', units: [...units] as number[], to };
      if (path !== undefined) o.path = [...(path as string[])];
      return o;
    }
    case 'declareWar':
    case 'offerPeace':
    case 'offerPact':
    case 'offerAlliance':
      return isPlayer(v.target) ? { type: v.type, target: v.target } : null;
    case 'leaveAlliance':
      return { type: 'leaveAlliance' };
    case 'offerDeal': {
      const give = parseCost(v.give);
      const get = parseCost(v.get);
      if (!isPlayer(v.target) || !give || !get || (v.pact !== undefined && !isBool(v.pact))) return null;
      const o: Order = { type: 'offerDeal', target: v.target, give, get };
      if (v.pact !== undefined) o.pact = v.pact as boolean;
      return o;
    }
    case 'answer':
      return isInt(v.offer, 0, BIG) && isBool(v.accept) ? { type: 'answer', offer: v.offer, accept: v.accept } : null;
    case 'setCapital':
      return isPlace(v.province) ? { type: 'setCapital', province: v.province } : null;
    case 'ready':
      return { type: 'ready' };
    default:
      return null;
  }
}

/** A whole order list; null if it is not a list, too long, or any entry is malformed. */
export function parseOrders(v: unknown): Order[] | null {
  if (!Array.isArray(v) || v.length > MAX_ORDERS) return null;
  const out: Order[] = [];
  for (const o of v) {
    const p = parseOrder(o);
    if (!p) return null;
    out.push(p);
  }
  return out;
}

function parseLobbyOp(v: unknown): LobbyOp | null {
  if (!isObj(v)) return null;
  if (v.op === 'claim') return isInt(v.seat, 0, MAX_SEATS - 1) ? { op: 'claim', seat: v.seat } : null;
  if (v.op === 'release') return { op: 'release' };
  if (v.op === 'name') {
    const name = cleanName(v.name);
    return name ? { op: 'name', name } : null;
  }
  return null;
}

function parseSettings(v: unknown): RoomSettings | null {
  if (!isObj(v)) return null;
  if (!oneOf(PACE_IDS, v.pace) || !(v.timer === null || isInt(v.timer, 10, 3600)) || !isBool(v.tips)) return null;
  return { pace: v.pace, timer: v.timer as number | null, tips: v.tips };
}

function parseSeat(v: unknown): Seat | null {
  if (!isObj(v)) return null;
  const { kind, name, clientId, connected, difficulty } = v;
  if (!oneOf(['open', 'human', 'bot', 'closed'] as const, kind) || !oneOf(DIFFICULTIES, difficulty) || !isBool(connected)) return null;
  if (!(clientId === null || (typeof clientId === 'string' && CLIENT_ID_RE.test(clientId)))) return null;
  if (kind === 'open' || kind === 'closed') {
    if (name !== '' || clientId !== null || connected) return null;
  } else if (cleanName(name) !== name) return null;
  if (kind === 'human' && clientId === null) return null;
  return { kind, name: name as string, clientId: clientId as string | null, connected, difficulty };
}

function parseSeatInfo(v: unknown): SeatInfo | null {
  const seat = parseSeat(v);
  if (!seat || !isObj(v)) return null;
  if (!(v.player === null || isPlayer(v.player)) || !isBool(v.ready) || !isBool(v.botControlled) || !isInt(v.missedRounds, 0, BIG)) return null;
  return { ...seat, player: v.player as string | null, ready: v.ready, botControlled: v.botControlled, missedRounds: v.missedRounds };
}

const PHASES = ['lobby', 'playing', 'over'] as const;

export function parseRoomInfo(v: unknown): RoomInfo | null {
  if (!isObj(v)) return null;
  const { rev, hostEpoch, hostId, phase, seats, settings, round, remainingMs } = v;
  if (!isInt(rev, 0, Number.MAX_SAFE_INTEGER) || !isInt(hostEpoch, 0, Number.MAX_SAFE_INTEGER)) return null;
  if (typeof hostId !== 'string' || !CLIENT_ID_RE.test(hostId) || !oneOf(PHASES, phase) || !isInt(round, 0, BIG)) return null;
  if (!(remainingMs === null || isInt(remainingMs, 0, 24 * 3600 * 1000))) return null;
  if (!Array.isArray(seats) || seats.length !== MAX_SEATS) return null;
  const parsedSeats = seats.map(parseSeatInfo);
  if (parsedSeats.some((s) => !s)) return null;
  const s = parseSettings(settings);
  if (!s) return null;
  return { rev, hostEpoch, hostId, phase, seats: parsedSeats as SeatInfo[], settings: s, round, remainingMs: remainingMs as number | null };
}

/**
 * Structural check of a PlayerView from the host, so a hostile "host" cannot crash a guest's renderer.
 * Deep game legality is not re-checked (the host is the authority); strings shown to people are.
 */
export function validView(v: unknown): v is PlayerView {
  if (!isObj(v) || !isPlayer(v.me) || !isInt(v.round, 0, BIG) || !isInt(v.season, 0, 3) || !isInt(v.era, 1, 99)) return false;
  if (!isObj(v.self) || v.self.id !== v.me || !isObj(v.self.stock) || !isObj(v.provinces) || !Array.isArray(v.units)) return false;
  if (!Array.isArray(v.players) || v.players.length > MAX_SEATS) return false;
  if (!v.players.every((p) => isObj(p) && isPlayer(p.id) && cleanName(p.name) === p.name)) return false;
  if (!isObj(v.diplomacy) || !Array.isArray(v.news) || !Array.isArray(v.orders) || !isObj(v.options) || !isObj(v.victory)) return false;
  if (!v.units.every((u) => isObj(u) && isInt(u.id, 0, BIG) && oneOf(UNIT_TYPES, u.type) && isPlace(u.at) && isPlayer(u.owner))) return false;
  if (!v.news.every((n) => isObj(n) && typeof n.text === 'string' && n.text.length <= MAX_TEXT)) return false;
  if (!(v.report === null || (isObj(v.report) && Array.isArray(v.report.events) && Array.isArray(v.report.battles)))) return false;
  return true;
}

function parseBackupPart(v: unknown): BackupPart | null {
  if (!isObj(v)) return null;
  const { hostEpoch, hostId, rev, pair, part, sum, data } = v;
  if (!isInt(hostEpoch, 0, Number.MAX_SAFE_INTEGER) || !isInt(rev, 0, Number.MAX_SAFE_INTEGER) || !isInt(pair, 0, 7)) return null;
  if (typeof hostId !== 'string' || !CLIENT_ID_RE.test(hostId) || !(part === 0 || part === 1)) return null;
  if (typeof sum !== 'string' || !/^[0-9a-f]{16}$/.test(sum) || typeof data !== 'string' || !B64_RE.test(data)) return null;
  return { hostEpoch, hostId, rev, pair, part, sum, data };
}

/** Parses any war message; null for anything malformed or not ours. Never throws. */
export function parseWarMessage(raw: unknown): WarMessage | null {
  try {
    if (!isObj(raw) || raw.g !== GAME_TAG) return null;
    switch (raw.t) {
      case 'hello': {
        const name = cleanName(raw.name);
        return isInt(raw.v, 0, 1e6) && typeof raw.key === 'string' && KEY_RE.test(raw.key) && name
          ? { g: 'war', t: 'hello', v: raw.v, key: raw.key, name }
          : null;
      }
      case 'lobby': {
        const op = parseLobbyOp(raw.op);
        return op ? { g: 'war', t: 'lobby', op } : null;
      }
      case 'orders': {
        const orders = parseOrders(raw.orders);
        return orders && isInt(raw.round, 0, BIG) ? { g: 'war', t: 'orders', round: raw.round, orders } : null;
      }
      case 'ready':
        return isInt(raw.round, 0, BIG) && isBool(raw.ready) ? { g: 'war', t: 'ready', round: raw.round, ready: raw.ready } : null;
      case 'state': {
        const info = parseRoomInfo(raw.info);
        if (!info) return null;
        if (raw.view !== null && !validView(raw.view)) return null;
        return { g: 'war', t: 'state', info, view: raw.view as PlayerView | null };
      }
      case 'reject':
        return typeof raw.reason === 'string' && raw.reason.length <= 300 ? { g: 'war', t: 'reject', reason: raw.reason } : null;
      case 'orderErrors': {
        const { errors } = raw;
        if (!isInt(raw.round, 0, BIG) || !Array.isArray(errors) || errors.length > MAX_ORDERS) return null;
        if (!errors.every((e) => isObj(e) && isInt(e.index, 0, MAX_ORDERS) && typeof e.error === 'string' && e.error.length <= 300)) return null;
        return { g: 'war', t: 'orderErrors', round: raw.round, errors: errors.map((e) => ({ index: e.index as number, error: e.error as string })) };
      }
      case 'backup':
      case 'backupReply': {
        const part = parseBackupPart(raw.part);
        return part ? { g: 'war', t: raw.t, part } : null;
      }
      case 'backupRequest':
        return { g: 'war', t: 'backupRequest' };
      default:
        return null;
    }
  } catch {
    return null;
  }
}

/** Structural check of a stored or reconstructed Room. The game state is checked loosely (it came from a host). */
export function parseRoom(v: unknown): Room | null {
  try {
    if (!isObj(v)) return null;
    const { rev, hostEpoch, hostId, phase, seats, settings, seatPlayer, game } = v;
    if (!isInt(rev, 0, Number.MAX_SAFE_INTEGER) || !isInt(hostEpoch, 0, Number.MAX_SAFE_INTEGER)) return null;
    if (typeof hostId !== 'string' || !CLIENT_ID_RE.test(hostId) || !oneOf(PHASES, phase)) return null;
    if (!Array.isArray(seats) || seats.length !== MAX_SEATS) return null;
    const parsedSeats = seats.map(parseSeat);
    if (parsedSeats.some((s) => !s)) return null;
    const s = parseSettings(settings);
    if (!s || !Array.isArray(seatPlayer) || seatPlayer.length !== MAX_SEATS || !seatPlayer.every((p) => p === null || isPlayer(p))) return null;
    if (phase === 'lobby' ? game !== null : !(isObj(game) && game.version === 3 && Array.isArray(game.players) && isObj(game.provinces))) return null;
    return { rev, hostEpoch, hostId, phase, seats: parsedSeats as Seat[], settings: s, seatPlayer: [...seatPlayer] as (string | null)[], game: game as WarState | null };
  } catch {
    return null;
  }
}
