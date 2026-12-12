// Online session for World Civilizations: one class for both roles. The host runs the engine (authority.ts),
// keeps the round timer, plans bot seats, saves the room in its browser and sends every connected player
// their own fog-filtered view. A guest sends orders and Ready and renders what the host sends.
// Roles can switch: a guest can take over a lost host from the split backup (backup.ts); a host that sees a
// higher-ranked host demotes itself. Same patterns and room codes as the Monopoly session (src/net/session.ts).

import { clientIdFromKey } from '../../net/protocol';
import type { Transport } from '../../net/transport';
import type { MapDef, Order, PlayerView } from '../types';
import {
  applyLobbyOp, applyOrders, botSeat, createRoom, idleBot, playerOf, resetPresence, resolve, roundDue, roomInfo, seatOf,
  setConnected, setReady, setSeat, setSettings, startGame, viewForClient, waitingFor,
} from './authority';
import type { BotPlanner, Result } from './authority';
import { joinBest, splitBackup } from './backup';
import { WAR_PROTOCOL_VERSION, cleanName, parseRoom, parseWarMessage } from './protocol';
import type { BackupPart, HostMessage, LobbyOp, Room, RoomInfo, RoomSettings, SeatKind, WarMessage } from './protocol';

export { formatRoomCode, newRoomCode, normalizeRoomCode, roomCodeFromHash, roomLink, setRoomInUrl } from '../../net/session';

export type WarRole = 'host' | 'guest';
/**
 * - `connecting`: guest waiting for the first message from a host.
 * - `connected`: host, or guest following a live host.
 * - `host-lost`: the host's connection dropped. Wait for it (a reload resumes it) or `takeOverAsHost()`.
 * - `taking-over`: collecting the backup halves from other players.
 * - `closed`: after `leave()`.
 */
export type WarStatus = 'connecting' | 'connected' | 'host-lost' | 'taking-over' | 'closed';

export interface WarSessionEvent {
  /** This client's own action was refused (show it as a toast). */
  rejected?: string;
  /** Engine errors for orders this client sent (index into the list sent). */
  orderErrors?: { index: number; error: string }[];
}
export type WarSessionListener = (e: WarSessionEvent) => void;
export type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export interface WarSessionOptions {
  transport: Transport;
  /** Room this transport joined; saved with the host's room so a reload can rejoin it. */
  roomCode: string;
  /** Display name (trimmed, max 16 chars). */
  name: string;
  /** Defaults to localStorage; null keeps nothing. Storage errors are ignored. */
  storage?: StorageLike | null;
  /** Host: plans bot seats and botted realms. Default: idle (standing orders only). */
  planner?: BotPlanner;
  /** Host: map to play (tests). Default: the generated Crown of Ten. */
  map?: MapDef;
  /** Host: game seed source. Default Date.now. */
  seed?: () => number;
  /** Host: pause between "everyone is Ready" and resolving, ms (lets the last Ready show). Default 400. */
  resolveDelayMs?: number;
  /** Guest: how long a takeover waits for backup halves, ms. Default 4000. */
  takeoverTimeoutMs?: number;
  /** Clock (tests). Default Date.now. */
  now?: () => number;
  /** Host: lobby settings for a new room. */
  settings?: Partial<RoomSettings>;
}

export interface WarHostSave {
  roomCode: string;
  room: Room;
}

const CLIENT_KEY = 'world-civ-net-client-v1';
const HOST_SAVE_KEY = 'world-civ-net-host-v1';
const KEY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function store(storage: StorageLike | null | undefined) {
  const s = (): StorageLike | null => {
    if (storage !== undefined) return storage;
    try {
      return globalThis.localStorage ?? null;
    } catch {
      return null;
    }
  };
  const attempt = <T>(fn: (st: StorageLike) => T): T | null => {
    try {
      const st = s();
      return st ? fn(st) : null;
    } catch {
      return null;
    }
  };
  return {
    get: (k: string) => attempt((st) => st.getItem(k)),
    set: (k: string, v: string) => void attempt((st) => st.setItem(k, v)),
    remove: (k: string) => void attempt((st) => st.removeItem(k)),
  };
}

function clientKey(st: ReturnType<typeof store>) {
  const saved = st.get(CLIENT_KEY);
  if (saved && /^[A-Za-z0-9]{16,64}$/.test(saved)) return saved;
  const bytes = crypto.getRandomValues(new Uint8Array(26));
  const key = Array.from(bytes, (b) => KEY_ALPHABET[b & 31]).join('');
  st.set(CLIENT_KEY, key);
  return key;
}

/** The unfinished online game this browser was hosting, if any. Rejoin `roomCode` and pass `room` as `resume`. */
export function loadWarHostSave(storage?: StorageLike | null): WarHostSave | null {
  try {
    const raw = JSON.parse(store(storage).get(HOST_SAVE_KEY) ?? 'null');
    const room = parseRoom(raw?.room);
    const roomCode = typeof raw?.roomCode === 'string' && /^[A-Z0-9]{12}$/.test(raw.roomCode) ? raw.roomCode : null;
    return room && roomCode && room.phase !== 'over' ? { roomCode, room } : null;
  } catch {
    return null;
  }
}

export function clearWarHostSave(storage?: StorageLike | null) {
  store(storage).remove(HOST_SAVE_KEY);
}

type Ranked = { hostEpoch: number; hostId: string };
/** a's host beats b's: higher epoch, then lower hostId. */
const outranks = (a: Ranked, b: Ranked) => a.hostEpoch > b.hostEpoch || (a.hostEpoch === b.hostEpoch && a.hostId < b.hostId);

const msg = <T extends Omit<WarMessage, 'g'>>(m: T) => ({ g: 'war' as const, ...m });

export class WarSession {
  private _role: WarRole;
  private _status: WarStatus;
  /** Host only: the full room. */
  private room: Room | null = null;
  /** Latest room info (host: derived from the room). */
  private _info: RoomInfo | null = null;
  /** Latest own view (host: derived). */
  private _view: PlayerView | null = null;
  private _lastRejection: string | null = null;
  private _networkError: string | null = null;
  /** Guest: local clock time when the planning timer ends. */
  private guestEndsAt: number | null = null;
  private name: string;
  private readonly key: string;
  private readonly transport: Transport;
  private readonly st: ReturnType<typeof store>;
  private readonly planner: BotPlanner;
  private readonly map: MapDef | undefined;
  private readonly seed: () => number;
  private readonly resolveDelayMs: number;
  private readonly takeoverTimeoutMs: number;
  private readonly now: () => number;
  private hostPeer: string | null = null;
  private readonly peerSet = new Set<string>();
  /** Host: transport peer id -> clientId (from hello). */
  private readonly peerClients = new Map<string, string>();
  /** Host: clientId -> name from hello. */
  private readonly helloNames = new Map<string, string>();
  private readonly listeners = new Set<WarSessionListener>();
  /** Host: when the current planning phase ends (host clock), or null. */
  private roundEndsAt: number | null = null;
  private roundTimer: ReturnType<typeof setTimeout> | undefined;
  private resolveTimer: ReturnType<typeof setTimeout> | undefined;
  private takeoverTimer: ReturnType<typeof setTimeout> | undefined;
  /** Host: round and epoch of the last backup sent. */
  private backupMark = '';
  /** Guest: backup halves this client holds, and halves collected during a takeover. */
  private readonly heldParts = new Map<string, BackupPart>();
  private collected: BackupPart[] = [];

  readonly roomCode: string;
  /** This browser's public id. */
  readonly clientId: string;

  /** @internal Use hostWarSession or joinWarSession. */
  constructor(opts: WarSessionOptions, role: WarRole, resume?: Room) {
    this.transport = opts.transport;
    this.roomCode = opts.roomCode;
    this.name = cleanName(opts.name) ?? 'Player';
    this.st = store(opts.storage);
    this.planner = opts.planner ?? idleBot;
    this.map = opts.map;
    this.seed = opts.seed ?? Date.now;
    this.resolveDelayMs = opts.resolveDelayMs ?? 400;
    this.takeoverTimeoutMs = opts.takeoverTimeoutMs ?? 4000;
    this.now = opts.now ?? Date.now;
    this.key = clientKey(this.st);
    this.clientId = clientIdFromKey(this.key);
    this._role = role;
    this._status = role === 'host' ? 'connected' : 'connecting';

    const t = this.transport;
    t.onPeerJoin((p) => this.live() && this.peerJoined(p));
    t.onPeerLeave((p) => this.live() && this.peerLeft(p));
    t.onMessage((raw, from) => {
      if (!this.live()) return;
      const m = parseWarMessage(raw);
      if (m) this.received(m, from);
    });
    t.onError((message) => {
      this._networkError = message;
      this.emit({});
    });

    if (role === 'host') {
      if (resume) {
        const r = structuredClone(resume);
        r.hostEpoch += 1;
        this.becomeHost(r);
      } else {
        this.becomeHost(createRoom(this.clientId, this.name, opts.settings));
      }
    }
  }

  // ----- state (read-only) -----

  get role(): WarRole {
    return this._role;
  }
  get isHost(): boolean {
    return this._role === 'host';
  }
  get status(): WarStatus {
    return this._status;
  }
  /** Public room info: seats, settings, phase, round. Null until a guest hears from a host. */
  get info(): RoomInfo | null {
    return this._info;
  }
  /** This client's own fog-filtered view, or null (lobby, spectator). */
  get view(): PlayerView | null {
    return this._view;
  }
  /** This client's seat index, or null when watching. */
  get selfSeat(): number | null {
    const i = this._info?.seats.findIndex((s) => s.kind === 'human' && s.clientId === this.clientId) ?? -1;
    return i < 0 ? null : i;
  }
  /** This client's engine player id once the game started. */
  get selfPlayer(): string | null {
    const i = this.selfSeat;
    return i === null ? null : this._info?.seats[i].player ?? null;
  }
  get peers(): number {
    return this.peerSet.size;
  }
  get lastRejection(): string | null {
    return this._lastRejection;
  }
  get networkError(): string | null {
    return this._networkError;
  }
  /** Local clock time when planning ends, or null for no timer. */
  get timerEndsAt(): number | null {
    return this._role === 'host' ? (this.room?.phase === 'playing' ? this.roundEndsAt : null) : this.guestEndsAt;
  }
  /** Player ids still planning (connected humans not Ready and not botted). */
  waitingFor(): string[] {
    if (this.room) return waitingFor(this.room);
    const info = this._info;
    if (!info || info.phase !== 'playing') return [];
    return info.seats.filter((s) => s.kind === 'human' && s.connected && s.player && !s.botControlled && !s.ready).map((s) => s.player!);
  }
  /** True when this client holds at least one backup half (shown as "you can take over"). */
  get holdsBackup(): boolean {
    return this.heldParts.size > 0;
  }

  subscribe(listener: WarSessionListener): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  // ----- playing -----

  /**
   * Replace this seat's orders for the current round. The host checks them at once and returns the
   * engine's errors; a guest gets them back asynchronously as an `orderErrors` event.
   */
  submitOrders(orders: Order[]): { index: number; error: string }[] {
    const round = this._view?.round ?? -1;
    if (this.room) {
      const r = applyOrders(this.room, this.clientId, round, orders);
      if (!r.ok) {
        this.reject(r.reason);
        return orders.map((_, index) => ({ index, error: r.reason }));
      }
      this.commit();
      return r.errors ?? [];
    }
    this.toHost(msg({ t: 'orders', round, orders }));
    return [];
  }

  /** Mark this seat Ready (or not) for the current round. */
  setReady(ready = true) {
    const round = this._view?.round ?? -1;
    if (this.room) this.local(setReady(this.room, this.clientId, round, ready));
    else this.toHost(msg({ t: 'ready', round, ready }));
  }

  // ----- lobby (own seat) -----

  claimSeat(seat: number) {
    this.lobby({ op: 'claim', seat });
  }
  releaseSeat() {
    this.lobby({ op: 'release' });
  }
  setName(name: string) {
    const clean = cleanName(name);
    if (!clean) return this.reject('Names are 1 to 16 characters');
    this.name = clean;
    if (this.selfSeat !== null) this.lobby({ op: 'name', name: clean });
    else if (this._role === 'guest') this.sendHello();
  }

  // ----- host only -----

  /** Make a seat open, a bot or closed (wild land), or change a bot's difficulty. Lobby only. */
  setSeat(seat: number, patch: { kind?: Exclude<SeatKind, 'human'>; difficulty?: 'easy' | 'normal' | 'hard' }) {
    this.hostOnly((r) => setSeat(r, seat, patch));
  }
  setSettings(patch: Partial<RoomSettings>) {
    this.hostOnly((r) => setSettings(r, patch));
  }
  start() {
    this.hostOnly((r) => {
      const res = startGame(r, this.seed(), this.map ? { map: this.map } : {});
      if (res.ok) this.startPlanningTimer();
      return res;
    });
  }
  /** Hand an away player's realm to a bot now. They get it back by acting or rejoining. */
  botSeat(seat: number) {
    this.hostOnly((r) => botSeat(r, seat));
  }

  // ----- host changes -----

  /**
   * Become the host after the host was lost. In the lobby this rebuilds the room from the last info.
   * In a game it joins the two backup halves (own and/or asked from other players); the new host has
   * hostEpoch + 2, so it also outranks the old host resuming from its save.
   */
  takeOverAsHost() {
    if (this._role === 'host') return this.reject('You are already the host');
    const info = this._info;
    if (!info) return this.reject('Nothing to take over yet');
    if (info.phase === 'lobby') {
      const room: Room = {
        rev: info.rev, hostEpoch: info.hostEpoch + 2, hostId: this.clientId, phase: 'lobby',
        seats: info.seats.map(({ kind, name, clientId, connected, difficulty }) => ({ kind, name, clientId, connected, difficulty })),
        settings: { ...info.settings }, seatPlayer: info.seats.map(() => null), game: null,
      };
      const old = room.seats.findIndex((s) => s.kind === 'human' && s.clientId === info.hostId);
      if (old >= 0) room.seats[old] = { kind: 'open', name: '', clientId: null, connected: false, difficulty: 'normal' };
      if (seatOf(room, this.clientId) === null) {
        const free = room.seats.findIndex((s) => s.kind === 'open');
        if (free >= 0) room.seats[free] = { kind: 'human', name: this.name, clientId: this.clientId, connected: true, difficulty: 'normal' };
      }
      return this.becomeHost(room);
    }
    this._status = 'taking-over';
    this.collected = [...this.heldParts.values()];
    if (this.tryAssemble()) return;
    this.transport.send(msg({ t: 'backupRequest' }));
    clearTimeout(this.takeoverTimer);
    this.takeoverTimer = setTimeout(() => {
      if (this._status !== 'taking-over') return;
      this._status = 'host-lost';
      this.reject('No backup of the game could be found. Wait for the host to come back.');
    }, this.takeoverTimeoutMs);
    this.emit({});
  }

  /** Leave the room. A host also drops its save (a deliberate exit, unlike a reload). */
  leave() {
    if (this._status === 'closed') return;
    this.clearTimers();
    if (this._role === 'host') this.st.remove(HOST_SAVE_KEY);
    this._status = 'closed';
    this.transport.leave();
    this.emit({});
  }

  // ----- internals -----

  private live() {
    return this._status !== 'closed';
  }

  private clearTimers() {
    clearTimeout(this.roundTimer);
    clearTimeout(this.resolveTimer);
    clearTimeout(this.takeoverTimer);
    this.resolveTimer = undefined;
  }

  private emit(e: WarSessionEvent) {
    for (const l of [...this.listeners]) {
      try {
        l(e);
      } catch {
        /* a listener error must not break the session */
      }
    }
  }

  private reject(reason: string) {
    this._lastRejection = reason;
    this.emit({ rejected: reason });
  }

  private local(r: Result) {
    if (r.ok) this.commit();
    else this.reject(r.reason);
  }

  private hostOnly(fn: (r: Room) => Result) {
    if (!this.room) return this.reject('Only the host can do that');
    this.local(fn(this.room));
  }

  private lobby(op: LobbyOp) {
    if (this.room) this.local(applyLobbyOp(this.room, this.clientId, op, this.name));
    else this.toHost(msg({ t: 'lobby', op }));
  }

  private toHost(m: WarMessage) {
    if (!this.hostPeer || this._status !== 'connected') return this.reject('Not connected to the host');
    this.transport.send(m, this.hostPeer);
  }

  private sendHello() {
    if (this.hostPeer) this.transport.send(msg({ t: 'hello', v: WAR_PROTOCOL_VERSION, key: this.key, name: this.name }), this.hostPeer);
  }

  private remainingMs(): number | null {
    return this.roundEndsAt === null ? null : Math.max(0, this.roundEndsAt - this.now());
  }

  private stateFor(clientId: string | null): HostMessage {
    const room = this.room!;
    return msg({ t: 'state', info: roomInfo(room, this.remainingMs()), view: clientId ? viewForClient(room, clientId) : null });
  }

  /** Host: rev + 1, save, send every peer its own view, back up, schedule resolution, notify. */
  private commit() {
    const room = this.room!;
    room.rev += 1;
    this.st.set(HOST_SAVE_KEY, JSON.stringify({ roomCode: this.roomCode, room }));
    const known = new Set<string>();
    for (const [peer, clientId] of this.peerClients) {
      known.add(peer);
      this.transport.send(this.stateFor(clientId), peer);
    }
    for (const peer of this.peerSet) if (!known.has(peer)) this.transport.send(this.stateFor(null), peer);
    this._info = roomInfo(room, this.remainingMs());
    this._view = viewForClient(room, this.clientId);
    this.sendBackups();
    this.scheduleResolve();
    this.emit({});
  }

  private startPlanningTimer() {
    clearTimeout(this.roundTimer);
    const room = this.room;
    const secs = room?.phase === 'playing' ? room.settings.timer : null;
    this.roundEndsAt = secs ? this.now() + secs * 1000 : null;
    if (secs) this.roundTimer = setTimeout(() => this.timerExpired(), secs * 1000);
  }

  private timerExpired() {
    if (this._role !== 'host' || !this.live() || !this.room || this.room.phase !== 'playing') return;
    this.resolveNow();
  }

  private scheduleResolve() {
    const room = this.room;
    if (!room || this.resolveTimer !== undefined || !roundDue(room, false)) return;
    const round = room.game!.round;
    this.resolveTimer = setTimeout(() => {
      this.resolveTimer = undefined;
      if (this._role !== 'host' || !this.live() || this.room?.game?.round !== round) return;
      if (roundDue(this.room, false)) this.resolveNow();
    }, this.resolveDelayMs);
  }

  private resolveNow() {
    const room = this.room!;
    clearTimeout(this.resolveTimer);
    this.resolveTimer = undefined;
    const r = resolve(room, this.planner);
    if (!r.ok) return this.reject(r.reason);
    this.startPlanningTimer();
    this.commit();
  }

  /** Host: after each new round, split the room for up to two pairs of connected guests. */
  private sendBackups() {
    const room = this.room!;
    if (room.phase !== 'playing' || !room.game) return;
    const mark = `${room.hostEpoch}:${room.game.round}:${this.peerClients.size}`;
    if (mark === this.backupMark) return;
    const holders: string[] = [];
    const bySeat = [...this.peerClients].map(([peer, id]) => ({ peer, seat: seatOf(room, id) }))
      .filter((x) => x.seat !== null && room.seats[x.seat].connected)
      .sort((a, b) => a.seat! - b.seat!);
    for (const x of bySeat) if (!holders.includes(x.peer)) holders.push(x.peer);
    if (!holders.length) return;
    this.backupMark = mark;
    const json = JSON.stringify(room);
    const meta = { hostEpoch: room.hostEpoch, hostId: room.hostId, rev: room.rev };
    // One guest: it holds both halves (no one else could take over anyway). Four or more: two pairs.
    const pairs = holders.length >= 4 ? [[holders[0], holders[1]], [holders[2], holders[3]]] : holders.length >= 2 ? [[holders[0], holders[1]]] : [[holders[0], holders[0]]];
    pairs.forEach(([a, b], pair) => {
      const [p0, p1] = splitBackup(json, meta, pair);
      this.transport.send(msg({ t: 'backup', part: p0 }), a);
      this.transport.send(msg({ t: 'backup', part: p1 }), b);
    });
  }

  private becomeHost(r: Room) {
    this.clearTimers();
    r.hostId = this.clientId;
    resetPresence(r);
    const mine = seatOf(r, this.clientId);
    if (mine !== null) setConnected(r, this.clientId, true);
    this._role = 'host';
    this.room = r;
    this._status = 'connected';
    this.hostPeer = null;
    this.peerClients.clear();
    this.helloNames.clear();
    this.heldParts.clear();
    this.collected = [];
    this.backupMark = '';
    this.startPlanningTimer();
    this.commit();
  }

  private demote(info: RoomInfo, view: PlayerView | null, from: string) {
    this.clearTimers();
    this.st.remove(HOST_SAVE_KEY);
    this._role = 'guest';
    this.room = null;
    this.peerClients.clear();
    this.helloNames.clear();
    this.follow(info, view, from);
  }

  /** Guest: adopt a host's message; say hello when the host changed or came back. */
  private follow(info: RoomInfo, view: PlayerView | null, from: string) {
    const hello = from !== this.hostPeer || this._status !== 'connected';
    clearTimeout(this.takeoverTimer);
    this._info = info;
    this._view = view;
    this.guestEndsAt = info.remainingMs === null ? null : this.now() + info.remainingMs;
    this.hostPeer = from;
    this._status = 'connected';
    if (hello) this.sendHello();
    this.emit({});
  }

  private peerJoined(p: string) {
    this.peerSet.add(p);
    if (this.room) this.transport.send(this.stateFor(null), p);
    this.emit({});
  }

  private peerLeft(p: string) {
    this.peerSet.delete(p);
    if (this.room) {
      const id = this.peerClients.get(p);
      this.peerClients.delete(p);
      const stillHere = id !== undefined && [...this.peerClients.values()].includes(id);
      if (id !== undefined && !stillHere && setConnected(this.room, id, false).ok) return this.commit();
    } else if (p === this.hostPeer && this._status === 'connected') {
      this._status = 'host-lost';
    }
    this.emit({});
  }

  private tryAssemble(): boolean {
    const json = joinBest(this.collected);
    if (!json) return false;
    let room: Room | null = null;
    try {
      room = parseRoom(JSON.parse(json));
    } catch {
      room = null;
    }
    if (!room) return false;
    room.hostEpoch += 2;
    this.becomeHost(room);
    return true;
  }

  private received(m: WarMessage, from: string) {
    switch (m.t) {
      case 'state':
        return this.receivedState(m.info, m.view, from);
      case 'backup':
        if (this._role === 'guest' && from === this.hostPeer) {
          const cur = this.heldParts.get(`${m.part.pair}:${m.part.part}`);
          if (!cur || outranks(m.part, cur) || (cur.hostEpoch === m.part.hostEpoch && m.part.rev >= cur.rev)) {
            this.heldParts.set(`${m.part.pair}:${m.part.part}`, m.part);
          }
        }
        return;
      case 'backupRequest':
        // Only give halves out once this client also lost the host, so nobody can peek during a live game.
        if (this._role === 'guest' && (this._status === 'host-lost' || this._status === 'taking-over')) {
          for (const part of this.heldParts.values()) this.transport.send(msg({ t: 'backupReply', part }), from);
        }
        return;
      case 'backupReply':
        if (this._status === 'taking-over') {
          this.collected.push(m.part);
          this.tryAssemble();
        }
        return;
      case 'reject':
        if (this._role === 'guest' && from === this.hostPeer) this.reject(m.reason);
        return;
      case 'orderErrors':
        if (this._role === 'guest' && from === this.hostPeer && m.errors.length) this.emit({ orderErrors: m.errors });
        return;
    }
    // Host from here on.
    const room = this.room;
    if (!room) return;
    const send = (x: WarMessage) => this.transport.send(x, from);
    if (m.t === 'hello') {
      if (m.v !== WAR_PROTOCOL_VERSION) return send(msg({ t: 'reject', reason: 'The host runs a different version of the game. Reload the page.' }));
      const id = clientIdFromKey(m.key);
      const prev = this.peerClients.get(from);
      this.peerClients.set(from, id);
      this.helloNames.set(id, m.name);
      let away = false;
      if (prev !== undefined && prev !== id && ![...this.peerClients.values()].includes(prev)) {
        this.helloNames.delete(prev);
        away = setConnected(room, prev, false).ok;
      }
      if (setConnected(room, id, true).ok || away) this.commit();
      else send(this.stateFor(id));
      return;
    }
    const id = this.peerClients.get(from);
    if (id === undefined) return; // no hello yet
    if (m.t === 'lobby') {
      const r = applyLobbyOp(room, id, m.op, this.helloNames.get(id) ?? 'Player');
      if (r.ok) this.commit();
      else send(msg({ t: 'reject', reason: r.reason }));
    } else if (m.t === 'orders') {
      const r = applyOrders(room, id, m.round, m.orders);
      if (!r.ok) return send(msg({ t: 'reject', reason: r.reason }));
      if (r.errors?.length) send(msg({ t: 'orderErrors', round: m.round, errors: r.errors }));
      this.commit();
    } else if (m.t === 'ready') {
      const r = setReady(room, id, m.round, m.ready);
      if (r.ok) this.commit();
      else send(msg({ t: 'reject', reason: r.reason }));
    }
  }

  private receivedState(info: RoomInfo, view: PlayerView | null, from: string) {
    if (this.room) {
      if (outranks(info, this.room)) this.demote(info, view, from);
      else if (outranks(this.room, info)) this.transport.send(this.stateFor(null), from); // tell the rival to stand down
      return;
    }
    const cur = this._info;
    const sameHost = cur && info.hostEpoch === cur.hostEpoch && info.hostId === cur.hostId;
    if (!cur || outranks(info, cur) || (sameHost && (from === this.hostPeer || this._status !== 'connected') && info.rev >= cur.rev)) {
      this.follow(info, view, from);
    }
  }

  /** @internal Tests: the host's room. */
  get hostRoom(): Room | null {
    return this.room;
  }
  /** @internal Tests: which player id this client plays, per the host. */
  playerFor(clientId: string): string | null {
    return this.room ? playerOf(this.room, clientId) : null;
  }
}

/** Host a room: a lobby with you in seat 0 and 9 open seats, or `resume` (from loadWarHostSave) with hostEpoch + 1. */
export function hostWarSession(opts: WarSessionOptions & { resume?: Room }): WarSession {
  return new WarSession(opts, 'host', opts.resume);
}

/** Join a room as a guest. You watch until you claim a seat; a returning player gets their seat back. */
export function joinWarSession(opts: WarSessionOptions): WarSession {
  return new WarSession(opts, 'guest');
}
