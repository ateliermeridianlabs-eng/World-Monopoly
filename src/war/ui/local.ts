// LocalController: hot-seat play on one device. Holds the full WarState; every human plans in turn behind a
// "Pass the device" screen (skipped when there is only one human), bots plan instantly at the start of the round.
import type { ControllerEvent, GameController, Phase, SubmitFeedback } from '../controller';
import { createGame, resolveRound, submitOrders, validateOrder, viewFor } from '../engine';
import type { CreateOptions } from '../engine';
import { ECONOMY, RESOURCES, mapIndex } from '../data';
import { NEUTRAL } from '../types';
import type { Order, PlayerSetup, PlayerView, Resource, WarState } from '../types';

// Bot package (src/war/bot/index.ts). Any of these export names is accepted:
//   planOrders(state: WarState, playerId: string): Order[]   (preferred; bots must only read viewFor(state, id))
//   planBot / planTurn with the same signature.
const botModules = import.meta.glob('../bot/index.ts', { eager: true }) as Record<string, Record<string, unknown>>;
type BotPlan = (state: WarState, playerId: string) => Order[];
const botApi = Object.values(botModules)[0];
const realBot = (botApi?.planOrders ?? botApi?.planBot ?? botApi?.planTurn) as BotPlan | undefined;
/** True when the real bot package is wired in (tests check this). */
export const usesRealBot = !!realBot;

/** Placeholder bot until the bot package lands: keeps its survivors fed, builds shelter and a farm, then Ready. */
export function placeholderBot(s: WarState, playerId: string): Order[] {
  const p = s.players.find((x) => x.id === playerId)!;
  const orders: Order[] = [];
  const try_ = (o: Order) => {
    const sim = submitOrders(s, playerId, [...orders, o]);
    if (!sim.errors.length) orders.push(o);
  };
  const labor: Partial<Record<Resource, number>> = {};
  for (const r of RESOURCES) labor[r] = 0;
  const pop = p.population;
  labor.food = Math.max(1, Math.ceil(pop * 0.5));
  labor.wood = Math.max(0, pop - labor.food - (pop >= 5 ? 1 : 0));
  labor.stone = pop - labor.food - labor.wood;
  try_({ type: 'setLabor', labor });
  if (p.capital) {
    for (const b of ['hut', 'farm', 'storehouse'] as const) try_({ type: 'build', province: p.capital, building: b });
  }
  const idx = mapIndex(s.mapId);
  for (const u of s.units.filter((x) => x.owner === playerId && (x.type === 'scout' || x.type === 'chief') && x.readyRound <= s.round)) {
    const wild = (idx.land.get(u.at) ?? []).find((n) => s.provinces[n]?.owner === NEUTRAL && !s.tribes[n]);
    if (wild && validateOrder(s, playerId, { type: 'move', units: [u.id], to: wild }) === null) try_({ type: 'move', units: [u.id], to: wild });
  }
  return orders;
}

const plan: BotPlan = (s, id) => {
  try {
    return (realBot ?? placeholderBot)(s, id);
  } catch (err) {
    console.warn('Bot planning failed, the bot passes this round.', err);
    return [];
  }
};

export const LOCAL_SAVE_KEY = 'war-v3-local-save';

export interface LocalSave {
  version: 3;
  state: WarState;
  savedAt: number;
}

export function loadLocalSave(storage: Storage | null = safeStorage()): LocalSave | null {
  try {
    const raw = storage?.getItem(LOCAL_SAVE_KEY);
    if (!raw) return null;
    const save = JSON.parse(raw) as LocalSave;
    if (save?.version !== 3 || save.state?.version !== 3) return null;
    mapIndex(save.state.mapId); // throws if that map is gone
    return save;
  } catch {
    return null;
  }
}

function safeStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export class LocalController implements GameController {
  private state: WarState;
  private humanIdx = 0;
  private _phase: Phase = 'pass';
  private listeners = new Set<(e: ControllerEvent) => void>();
  private endsAt: number | null = null;
  private timerHandle: ReturnType<typeof setTimeout> | null = null;
  /** Delay before resolving, so the "resolving" screen is visible (ms). Tests set 0. */
  resolveDelay = 350;

  static create(setup: PlayerSetup[], seed: number, options: CreateOptions): LocalController {
    return new LocalController(createGame(setup, seed, options));
  }

  constructor(state: WarState) {
    this.state = state;
    this.startRound();
  }

  private get humans(): string[] {
    return this.state.players.filter((p) => p.kind === 'human' && !p.botControlled).map((p) => p.id);
  }

  get seat(): string | null {
    return this.humans[this.humanIdx] ?? null;
  }

  get phase(): Phase {
    return this._phase;
  }

  /** Full state (local only: save files, debugging, end screen). */
  fullState(): WarState {
    return this.state;
  }

  /** Name of the human who plans next (pass screen). */
  seatName(): string {
    const id = this.seat;
    return this.state.players.find((p) => p.id === id)?.name ?? '';
  }

  humanCount(): number {
    return this.humans.length;
  }

  view(): PlayerView | null {
    const id = this.seat;
    return id ? viewFor(this.state, id) : null;
  }

  /** Any seat's view (end screen, spectating). */
  viewOf(playerId: string): PlayerView {
    return viewFor(this.state, playerId);
  }

  submit(orders: Order[]): SubmitFeedback {
    const id = this.seat;
    if (!id || this._phase !== 'planning') return { accepted: [], errors: orders.map((order, index) => ({ index, order, error: 'Not your turn to plan.' })) };
    const res = submitOrders(this.state, id, orders.filter((o) => o.type !== 'ready'));
    this.state = res.state;
    this.emit({ type: 'view' });
    const bad = new Set(res.errors.map((e) => e.index));
    return { accepted: orders.filter((_, i) => !bad.has(i) && orders[i].type !== 'ready'), errors: res.errors };
  }

  /** Hot-seat: the named human took the device; show their planning screen. */
  takeSeat(): void {
    if (this._phase !== 'pass') return;
    this.setPhase('planning');
    this.startTimer();
  }

  ready(): void {
    const id = this.seat;
    if (!id || this._phase !== 'planning') return;
    this.clearTimer();
    this.state = { ...this.state, ready: { ...this.state.ready, [id]: true } };
    this.humanIdx++;
    if (this.humanIdx < this.humans.length) {
      this.setPhase('pass');
      return;
    }
    this.setPhase('resolving');
    const go = () => {
      try {
        this.state = resolveRound(this.state);
      } catch (err) {
        console.error(err);
        this.emit({ type: 'error', message: `The round could not be resolved: ${(err as Error).message}` });
      }
      this.save();
      if (this.state.winner) {
        this.humanIdx = 0;
        this.setPhase('over');
        return;
      }
      this.startRound();
      this.emit({ type: 'view' });
    };
    if (this.resolveDelay > 0) setTimeout(go, this.resolveDelay);
    else go();
  }

  waitingFor(): string[] {
    return this.humans.filter((id) => !this.state.ready[id]);
  }

  timerEndsAt(): number | null {
    return this.endsAt;
  }

  subscribe(fn: (event: ControllerEvent) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  save(storage: Storage | null = safeStorage()) {
    try {
      storage?.setItem(LOCAL_SAVE_KEY, JSON.stringify({ version: 3, state: this.state, savedAt: Date.now() } satisfies LocalSave));
    } catch {
      /* storage full or blocked: play on without saving */
    }
  }

  private startRound() {
    // Bots plan instantly, with the same orders and validation as people.
    for (const p of this.state.players) {
      if (p.kind === 'human' && !p.botControlled) continue;
      const res = submitOrders(this.state, p.id, plan(this.state, p.id));
      this.state = res.state;
      this.state.ready[p.id] = true;
    }
    this.humanIdx = 0;
    if (!this.humans.length) {
      // Nobody to plan (all seats are bots): resolve straight away.
      this._phase = 'planning';
      this.ready();
      return;
    }
    this._phase = this.humans.length > 1 ? 'pass' : 'planning';
    this.emit({ type: 'phase', phase: this._phase });
    if (this._phase === 'planning') this.startTimer();
  }

  private setPhase(phase: Phase) {
    this._phase = phase;
    this.emit({ type: 'phase', phase });
  }

  private startTimer() {
    this.clearTimer();
    const secs = this.state.options.timer;
    if (!secs) return;
    this.endsAt = Date.now() + secs * 1000;
    this.emit({ type: 'timer', endsAt: this.endsAt });
    this.timerHandle = setTimeout(() => this.ready(), secs * 1000);
  }

  private clearTimer() {
    if (this.timerHandle) clearTimeout(this.timerHandle);
    this.timerHandle = null;
    if (this.endsAt !== null) {
      this.endsAt = null;
      this.emit({ type: 'timer', endsAt: null });
    }
  }

  private emit(e: ControllerEvent) {
    for (const fn of [...this.listeners]) fn(e);
  }
}

export const TIPS = ECONOMY.onboarding as Record<string, string>;
