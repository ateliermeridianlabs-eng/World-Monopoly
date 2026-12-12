// Online play screen: lobby (room code, invite link, 10 seats, settings, Start), the OnlineController the game
// screens talk to, and a small status strip during the game (room code, host lost, take over).
//
// How the setup screen uses this file (it is loaded with import('./online') so local play never downloads it):
//
//   const online = await import('./online');
//   const pending = online.pendingOnline();            // a #room= link or this browser's unfinished hosted game
//   online.mountOnline(root, { mode: 'host', name, onGame: (controller) => startGameScreens(controller) });
//   online.mountOnline(root, { mode: 'join', code, name, onGame });
//   online.mountOnline(root, { mode: 'resume', onGame }); // host reload: same room, same game
//
// onGame is called once, when the host starts the game (or at once when joining a game in progress). The
// controller is a GameController; the UI never touches the network itself.

import type { Transport } from '../../net/transport';
import type { ControllerEvent, GameController, Phase, SubmitFeedback } from '../controller';
import { PACES } from '../data';
import type { Order, PaceId, PlayerView } from '../types';
import { idleBot } from '../net/authority';
import type { BotPlanner } from '../net/authority';
import { DEFAULT_ONLINE_TIMER, MAX_SEATS, TIMER_CHOICES } from '../net/protocol';
import type { RoomInfo } from '../net/protocol';
import {
  clearWarHostSave, formatRoomCode, hostWarSession, joinWarSession, loadWarHostSave, newRoomCode, normalizeRoomCode,
  roomCodeFromHash, roomLink, setRoomInUrl,
} from '../net/session';
import type { WarSession, WarSessionOptions } from '../net/session';

// ---------- controller ----------

/** GameController over a WarSession. Works the same for the host and for guests. */
export class OnlineController implements GameController {
  private lastPhase: Phase;
  private lastTimer: number | null;
  constructor(readonly session: WarSession) {
    this.lastPhase = this.phase;
    this.lastTimer = this.timerEndsAt();
  }
  readonly online = true;

  get seat(): string | null {
    return this.session.selfPlayer;
  }

  get phase(): Phase {
    const info = this.session.info;
    const view = this.session.view;
    if (!info || info.phase === 'lobby') return 'lobby';
    if (info.phase === 'over' || view?.winner) return 'over';
    if (!view) return 'waiting'; // spectator
    if (!view.ready) return 'planning';
    return this.waitingFor().length === 0 ? 'resolving' : 'waiting';
  }

  view(): PlayerView | null {
    return this.session.view;
  }

  /**
   * Replaces this seat's orders. The host checks them at once. A guest's orders are checked by the host
   * a moment later; refused ones arrive as an 'error' event and the next view shows only accepted orders.
   */
  submit(orders: Order[]): SubmitFeedback {
    const errors = this.session.submitOrders(orders);
    const bad = new Set(errors.map((e) => e.index));
    return {
      accepted: orders.filter((_, i) => !bad.has(i)),
      errors: errors.map((e) => ({ index: e.index, order: orders[e.index], error: e.error })),
    };
  }

  ready(): void {
    this.session.setReady(true);
  }

  /** Online extra: take back Ready to change plans (before the round resolves). */
  unready(): void {
    this.session.setReady(false);
  }

  waitingFor(): string[] {
    return this.session.waitingFor();
  }

  timerEndsAt(): number | null {
    return this.session.timerEndsAt;
  }

  subscribe(fn: (event: ControllerEvent) => void): () => void {
    return this.session.subscribe((e) => {
      const safe = (ev: ControllerEvent) => {
        try {
          fn(ev);
        } catch {
          /* UI errors stay in the UI */
        }
      };
      if (e.rejected) safe({ type: 'error', message: e.rejected });
      if (e.orderErrors) for (const x of e.orderErrors) safe({ type: 'error', message: `Order ${x.index + 1} refused: ${x.error}` });
      const phase = this.phase;
      if (phase !== this.lastPhase) {
        this.lastPhase = phase;
        safe({ type: 'phase', phase });
      }
      const timer = this.timerEndsAt();
      if (timer !== this.lastTimer) {
        this.lastTimer = timer;
        safe({ type: 'timer', endsAt: timer });
      }
      safe({ type: 'view' });
    });
  }

  /** Leave the room (a host also deletes its save). */
  leave(): void {
    this.session.leave();
    setRoomInUrl(null);
  }
}

// ---------- bots ----------

type BotModule = Record<string, unknown>;
const botModules = import.meta.glob<BotModule>('../bot/index.ts');

/**
 * The bot planner from the bots package (src/war/bot/index.ts) if it is built, else an idle bot.
 * Accepts the first of planOrders, planBot, planTurn or plan, called with (view, state).
 */
export async function loadBotPlanner(): Promise<BotPlanner> {
  const load = Object.values(botModules)[0];
  if (!load) return idleBot;
  try {
    const mod = await load();
    for (const name of ['planOrders', 'planBot', 'planTurn', 'plan']) {
      const fn = mod[name];
      if (typeof fn === 'function') return (view, state) => (fn as BotPlanner)(view, state);
    }
  } catch {
    /* fall through */
  }
  return idleBot;
}

// ---------- entry points ----------

export type OnlineMode = 'host' | 'join' | 'resume';

export interface MountOptions {
  mode: OnlineMode;
  /** Room code to join (any format; dashes and case are ignored). */
  code?: string;
  /** Display name; the lobby lets people change it. */
  name?: string;
  /** Called once when the game starts (or at once when joining a game already running). */
  onGame: (controller: OnlineController) => void;
  /** Called after "Leave room" (show the setup screen again). */
  onExit?: () => void;
  /** Tests: a transport instead of the real peer-to-peer one. */
  transport?: (code: string) => Transport;
  /** Tests: extra session options. */
  session?: Partial<WarSessionOptions>;
}

const NAME_KEY = 'world-civ-online-name';

/** A pending online action for this page: a `#room=` invite link, or the game this browser was hosting. */
export function pendingOnline(): { mode: 'join' | 'resume'; code: string } | null {
  try {
    const save = loadWarHostSave();
    const fromHash = roomCodeFromHash(location.hash);
    if (save && (!fromHash || fromHash === save.roomCode)) return { mode: 'resume', code: save.roomCode };
    return fromHash ? { mode: 'join', code: fromHash } : null;
  } catch {
    return null;
  }
}

function savedName(): string {
  try {
    return localStorage.getItem(NAME_KEY) || 'Player';
  } catch {
    return 'Player';
  }
}

/** Shows the online lobby in `root` and wires up the session. Returns a handle to tear it down. */
export async function mountOnline(root: HTMLElement, opts: MountOptions): Promise<{ controller: OnlineController; destroy(): void } | null> {
  injectStyle();
  const name = opts.name?.trim() || savedName();
  let code: string | null;
  let resume: ReturnType<typeof loadWarHostSave> = null;
  if (opts.mode === 'host') code = newRoomCode();
  else if (opts.mode === 'resume') {
    resume = loadWarHostSave();
    code = resume?.roomCode ?? null;
  } else code = normalizeRoomCode(opts.code ?? '');
  if (!code) {
    root.replaceChildren(h('div', { class: 'wo-lobby' }, h('h1', {}, 'Online game'),
      h('p', { class: 'err' }, opts.mode === 'resume' ? 'There is no hosted game to resume in this browser.' : 'That room code is not valid. Codes have 12 letters and digits.'),
      button('Back', () => opts.onExit?.())));
    return null;
  }
  root.replaceChildren(h('div', { class: 'wo-lobby' }, h('h1', {}, 'Online game'), h('p', { class: 'muted' }, 'Connecting...')));
  const tabsOnly = typeof location !== 'undefined' && new URLSearchParams(location.search).get('net') === 'tabs';
  const makeTransport = opts.transport ??
    (tabsOnly ? (await import('../net/tabs-transport')).createTabsTransport : (await import('../../net/transport')).createTrysteroTransport);
  // Guests load the bots too: a guest that takes over as host must keep the bot seats playing.
  const planner = await loadBotPlanner();
  const base: WarSessionOptions = { transport: makeTransport(code), roomCode: code, name, planner, settings: { timer: DEFAULT_ONLINE_TIMER }, ...opts.session };
  // Tabs of one browser share localStorage, so each tab keeps its own identity in sessionStorage.
  if (tabsOnly && base.storage === undefined) base.storage = sessionStorage;
  const session = opts.mode === 'join' ? joinWarSession(base) : hostWarSession({ ...base, resume: resume?.room ?? undefined });
  setRoomInUrl(code);
  const controller = new OnlineController(session);
  let started = false;
  let strip: HTMLElement | null = null;
  let toast = '';

  const render = () => {
    const info = session.info;
    if (!started && info && info.phase !== 'lobby' && session.status === 'connected') {
      started = true;
      strip = document.createElement('div');
      strip.className = 'wo-strip';
      document.body.appendChild(strip);
      opts.onGame(controller);
    }
    if (started) renderStrip();
    else renderLobby();
  };

  const renderStrip = () => {
    if (!strip) return;
    const parts: (Node | string)[] = [h('span', { class: 'muted' }, `Room ${formatRoomCode(code!)}`)];
    if (session.isHost) parts.push(h('span', { class: 'muted' }, ` · hosting, ${session.peers} connected`));
    if (session.status === 'host-lost') {
      parts.push(h('span', { class: 'warn' }, ' The host left. '), button('Take over as host', () => session.takeOverAsHost(), 'primary'),
        h('span', { class: 'muted' }, ' or wait for them to reload.'));
    } else if (session.status === 'taking-over') parts.push(h('span', { class: 'warn' }, ' Taking over: collecting the game backup...'));
    if (session.networkError) parts.push(h('span', { class: 'err' }, ` ${session.networkError}`));
    if (toast) parts.push(h('span', { class: 'warn' }, ` ${toast}`));
    strip.replaceChildren(...parts);
  };

  const renderLobby = () => {
    const info = session.info;
    const link = roomLink(code!, location.href);
    const head = [
      h('h1', {}, 'Online game'),
      h('div', { class: 'wo-code' }, h('span', { class: 'muted' }, 'Room code '), h('strong', {}, formatRoomCode(code!))),
      h('div', { class: 'row' },
        button('Copy invite link', () => {
          void navigator.clipboard?.writeText(link).then(() => flash('Link copied'), () => flash(link));
        }),
        h('span', { class: 'muted' }, 'Send the link to up to 9 friends. Anyone with it can join this room.')),
    ];
    const status: (Node | string)[] = [];
    if (session.status === 'connecting') status.push(h('p', { class: 'muted' }, 'Looking for the host... this can take up to 20 seconds.'));
    if (session.status === 'host-lost') {
      status.push(h('p', { class: 'warn' }, 'The host left the room. ', button('Become the host', () => session.takeOverAsHost(), 'primary')));
    }
    if (session.networkError) status.push(h('p', { class: 'err' }, session.networkError));
    if (toast) status.push(h('p', { class: 'warn' }, toast));
    root.replaceChildren(h('div', { class: 'wo-lobby' }, ...head, ...status, ...(info ? lobbyBody(info) : [])));
  };

  const lobbyBody = (info: RoomInfo): Node[] => {
    const host = session.isHost;
    const mySeat = session.selfSeat;
    const rows = info.seats.map((s, i) => {
      const who: (Node | string)[] = [];
      if (s.kind === 'human') {
        who.push(s.name);
        if (s.clientId === session.clientId) who.push(h('span', { class: 'muted' }, ' (you)'));
        if (s.clientId === info.hostId) who.push(h('span', { class: 'muted' }, ' (host)'));
        if (!s.connected) who.push(h('span', { class: 'warn' }, ' away'));
      } else if (s.kind === 'bot') who.push(h('span', { class: 'muted' }, `Bot (${s.difficulty})`));
      else if (s.kind === 'closed') who.push(h('span', { class: 'muted' }, 'Closed: wild tribal land'));
      else who.push(h('span', { class: 'muted' }, 'Open (a bot plays it if nobody sits)'));
      const actions: Node[] = [];
      if (s.kind === 'open' && mySeat !== i) actions.push(button(mySeat === null ? 'Sit here' : 'Move here', () => session.claimSeat(i)));
      if (s.kind === 'human' && s.clientId === session.clientId && !host) actions.push(button('Stand up', () => session.releaseSeat()));
      if (host && s.kind !== 'human') {
        actions.push(select(['open', 'bot', 'closed'], s.kind, { open: 'Open', bot: 'Bot', closed: 'Closed' }, (v) => session.setSeat(i, { kind: v as 'open' | 'bot' | 'closed' })));
        if (s.kind === 'bot') actions.push(select(['easy', 'normal', 'hard'], s.difficulty, { easy: 'Easy', normal: 'Normal', hard: 'Hard' }, (v) => session.setSeat(i, { difficulty: v as 'easy' | 'normal' | 'hard' })));
      }
      if (host && s.kind === 'human' && s.clientId !== info.hostId) actions.push(button('Make open', () => session.setSeat(i, { kind: 'open' })));
      return h('tr', {}, h('td', {}, `Homeland ${i + 1}`), h('td', {}, ...who), h('td', {}, ...actions));
    });
    const nameInput = h('input', { value: myName(info), maxlength: '16', 'aria-label': 'Your name' }) as HTMLInputElement;
    const nameRow = h('div', { class: 'row' }, h('label', {}, 'Your name '), nameInput, button('Save', () => {
      session.setName(nameInput.value);
      try {
        localStorage.setItem(NAME_KEY, nameInput.value.trim());
      } catch {
        /* ignore */
      }
    }));
    const settings = info.settings;
    const paceNames = Object.fromEntries(Object.entries(PACES).map(([id, p]) => [id, `${p.name} (${p.rounds} rounds)`]));
    const timerNames: Record<string, string> = { none: 'No timer' };
    for (const t of TIMER_CHOICES) timerNames[String(t)] = `${t} seconds`;
    const settingsRow = host
      ? h('div', { class: 'row' },
        h('label', {}, 'Pace '), select(Object.keys(PACES), settings.pace, paceNames, (v) => session.setSettings({ pace: v as PaceId })),
        h('label', {}, 'Timer '), select(['45', '75', '120', 'none'], settings.timer === null ? 'none' : String(settings.timer), timerNames,
          (v) => session.setSettings({ timer: v === 'none' ? null : Number(v) })),
        h('label', {}, checkbox(settings.tips, (on) => session.setSettings({ tips: on })), ' Tips'))
      : h('p', { class: 'muted' }, `Pace ${paceNames[settings.pace] ?? settings.pace}, ${settings.timer ? `${settings.timer} second timer` : 'no timer'}.`);
    const humans = info.seats.filter((s) => s.kind === 'human').length;
    const footer = h('div', { class: 'row' },
      host ? button(`Start game (${humans} ${humans === 1 ? 'person' : 'people'}, ${info.seats.filter((s) => s.kind === 'open' || s.kind === 'bot').length} bots)`, () => session.start(), 'primary')
        : h('span', { class: 'muted' }, mySeat === null ? 'Pick a seat to play, or stay to watch.' : 'Waiting for the host to start.'),
      button('Leave room', () => {
        session.leave();
        setRoomInUrl(null);
        destroy();
        opts.onExit?.();
      }));
    return [nameRow, h('table', {}, h('tbody', {}, ...rows)), settingsRow, footer,
      h('p', { class: 'muted' }, 'The host\'s browser runs the game: keep that tab open. If the host leaves, another player can take over. Players who drop out are played by a bot after 2 missed rounds and get their realm back when they return.')];
  };

  const myName = (info: RoomInfo) => {
    const i = session.selfSeat;
    return i === null ? name : info.seats[i].name;
  };

  let flashTimer: ReturnType<typeof setTimeout> | undefined;
  const flash = (text: string) => {
    toast = text;
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => {
      toast = '';
      render();
    }, 4000);
    render();
  };

  const unsub = session.subscribe((e) => {
    if (e.rejected) return flash(e.rejected);
    render();
  });
  const destroy = () => {
    unsub();
    clearTimeout(flashTimer);
    strip?.remove();
  };
  render();
  return { controller, destroy };
}

/** Removes this browser's hosted-game save (for a "forget it" button next to Resume). */
export function forgetHostedGame() {
  clearWarHostSave();
}

export { MAX_SEATS };

// ---------- tiny DOM helpers (text is always set as text, never as HTML) ----------

function h(tag: string, attrs: Record<string, string>, ...children: (Node | string)[]): HTMLElement {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'value') (el as HTMLInputElement).value = v;
    else el.setAttribute(k, v);
  }
  el.append(...children);
  return el;
}

function button(label: string, onClick: () => void, cls = ''): HTMLButtonElement {
  const b = h('button', cls ? { class: cls, type: 'button' } : { type: 'button' }, label) as HTMLButtonElement;
  b.addEventListener('click', onClick);
  return b;
}

function select(values: string[], current: string, labels: Record<string, string>, onChange: (v: string) => void): HTMLSelectElement {
  const s = h('select', {}, ...values.map((v) => {
    const o = h('option', { value: v }, labels[v] ?? v) as HTMLOptionElement;
    o.selected = v === current;
    return o;
  })) as HTMLSelectElement;
  s.addEventListener('change', () => onChange(s.value));
  return s;
}

function checkbox(on: boolean, onChange: (on: boolean) => void): HTMLInputElement {
  const c = h('input', { type: 'checkbox' }) as HTMLInputElement;
  c.checked = on;
  c.addEventListener('change', () => onChange(c.checked));
  return c;
}

function injectStyle() {
  if (document.getElementById('wo-style')) return;
  const style = document.createElement('style');
  style.id = 'wo-style';
  style.textContent = `
.wo-lobby { max-width: 720px; margin: 32px auto; padding: 0 16px; }
.wo-lobby h1 { margin-bottom: 8px; }
.wo-lobby .row { display: flex; gap: 10px; align-items: center; margin: 12px 0; flex-wrap: wrap; }
.wo-lobby table { width: 100%; border-collapse: collapse; margin: 12px 0; }
.wo-lobby td { padding: 6px; border-bottom: 1px solid #26313d; }
.wo-lobby td:last-child { display: flex; gap: 6px; flex-wrap: wrap; }
.wo-code strong { font-size: 24px; letter-spacing: 2px; font-family: ui-monospace, monospace; }
.wo-strip { position: fixed; left: 8px; bottom: 8px; z-index: 50; max-width: calc(100vw - 16px); background: #17202aee; border: 1px solid #3a4756;
  border-radius: 8px; padding: 6px 10px; font-size: 12px; display: flex; gap: 4px; align-items: center; flex-wrap: wrap; }
`;
  document.head.appendChild(style);
}
