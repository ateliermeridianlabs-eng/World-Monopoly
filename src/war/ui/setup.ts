// Setup screen: 10 seats (Human, Bot with difficulty, Closed), pace, timer, tips, local or online.
import { CROWN_MAP, DEFAULT_MAP_ID, PACES, hasMap, mapIndex } from '../data';
import type { CreateOptions } from '../engine';
import type { Difficulty, PaceId, PlayerSetup } from '../types';
import { esc } from './dom';
import { openRules } from './rules';
import { realmLook } from './realms';

export type SeatKind = 'human' | 'bot' | 'closed';
export interface SeatPlan {
  kind: SeatKind;
  name: string;
  difficulty: Difficulty;
}

export interface SetupResult {
  setup: PlayerSetup[];
  seed: number;
  options: CreateOptions;
}

export interface SetupHandlers {
  start(r: SetupResult): void;
  resume: (() => void) | null;
  resumeInfo: string | null;
  /** ONLINE HOOK (P6): present when src/war/ui/online.ts exists. */
  online: ((mode: 'host' | 'join', code?: string) => void) | null;
  mapId?: string;
}

const KEY = 'war-v3-setup';

export function renderSetup(root: HTMLElement, h: SetupHandlers) {
  const mapId = h.mapId ?? (CROWN_MAP ? DEFAULT_MAP_ID : DEFAULT_MAP_ID);
  if (!hasMap(mapId)) {
    root.innerHTML = '<main class="war-setup"><h1>World Civilizations</h1><p>The map is missing. Run <code>npm run war-map</code>.</p></main>';
    return;
  }
  const idx = mapIndex(mapId);
  const homelands = idx.map.homelands;
  let saved: { seats?: SeatPlan[]; pace?: PaceId; timer?: number | null; tips?: boolean } = {};
  try {
    saved = JSON.parse(localStorage.getItem(KEY) ?? '{}');
  } catch {
    /* ignore */
  }
  const seats: SeatPlan[] = homelands.map((_, i) => saved.seats?.[i] ?? { kind: i === 0 ? 'human' : 'bot', name: i === 0 ? 'You' : `Player ${i + 1}`, difficulty: 'normal' });
  if (seats.length !== homelands.length || !seats.some((s) => s.kind === 'human')) seats.forEach((s, i) => (s.kind = i === 0 ? 'human' : s.kind));
  let pace: PaceId = saved.pace ?? 'standard';
  let timer: number | null = saved.timer ?? null;
  let tips = saved.tips ?? true;
  let error = '';

  const draw = () => {
    const humans = seats.filter((s) => s.kind === 'human').length;
    const bots = seats.filter((s) => s.kind === 'bot').length;
    const rows = homelands.map((realm, i) => {
      const look = realmLook(realm, i);
      const s = seats[i];
      const capital = idx.province.get(idx.capitals.get(realm) ?? '')?.name ?? '';
      return `<tr class="seat ${s.kind}">
        <td><span class="chip" style="--c:${look.color}"><b>${esc(look.emblem)}</b>${esc(look.name)}</span><br><small class="muted">capital ${esc(capital)}</small></td>
        <td><div class="seg">${(['human', 'bot', 'closed'] as SeatKind[]).map((k) => `<button class="small${s.kind === k ? ' on' : ''}" data-act="kind" data-i="${i}" data-k="${k}">${{ human: '🧑 Human', bot: '🤖 Bot', closed: '🌲 Wild' }[k]}</button>`).join('')}</div></td>
        <td>${s.kind === 'human' ? `<input data-act="name" data-i="${i}" value="${esc(s.name)}" maxlength="18" aria-label="Name for seat ${i + 1}">` : s.kind === 'bot' ? `<select data-act="diff" data-i="${i}" aria-label="Bot difficulty">${(['easy', 'normal', 'hard'] as Difficulty[]).map((d) => `<option value="${d}"${s.difficulty === d ? ' selected' : ''}>${d[0].toUpperCase() + d.slice(1)}</option>`).join('')}</select>` : '<small class="muted">Wild tribal land</small>'}</td>
      </tr>`;
    });
    root.innerHTML = `<main class="war-setup">
      <header class="title"><h1>World Civilizations</h1><p class="sub">Start with a Chief, three survivors and a campfire. Survive the first winter, grow a village into an empire, then fight for the Throne of the Crown of Ten.</p></header>
      ${h.resume ? `<div class="box resume"><b>Saved game</b> ${esc(h.resumeInfo ?? '')} <button class="primary" data-act="resume">Continue</button></div>` : ''}
      <section class="cols">
        <div>
          <h2>Seats</h2>
          <p class="muted">Quick setup: <button class="small" data-act="preset" data-p="solo">Me vs 9 bots</button> <button class="small" data-act="preset" data-p="duo">2 players + bots</button> <button class="small" data-act="preset" data-p="party">${homelands.length} people</button></p>
          <table class="seats">${rows.join('')}</table>
          <p class="muted">${humans} human${humans === 1 ? '' : 's'}, ${bots} bot${bots === 1 ? '' : 's'}${homelands.length - humans - bots ? `, ${homelands.length - humans - bots} wild homeland${homelands.length - humans - bots === 1 ? '' : 's'}` : ''}. Humans plan in turn on this device behind a pass screen.</p>
        </div>
        <div>
          <h2>Game</h2>
          <label>Length<select data-act="pace">${(Object.keys(PACES) as PaceId[]).map((p) => `<option value="${p}"${p === pace ? ' selected' : ''}>${esc(PACES[p].name)}: ${PACES[p].rounds} rounds${PACES[p].experimental ? ' (experimental)' : ''}</option>`).join('')}</select></label>${PACES[pace].experimental ? `<small class="muted" data-pace-note>${esc(PACES[pace].experimental!)}</small>` : ''}
          <label>Planning timer<select data-act="timer">${[null, 45, 75, 120].map((t) => `<option value="${t ?? ''}"${t === timer ? ' selected' : ''}>${t ? `${t} seconds per player` : 'No timer'}</option>`).join('')}</select></label>
          <label class="check"><input type="checkbox" data-act="tips"${tips ? ' checked' : ''}> Show tips in the first rounds</label>
          <div class="how">
            <h3>How it plays</h3>
            <ol><li><b>Survival</b> (rounds 1 to 20): feed your people through winter, claim land. Nobody can attack you.</li>
            <li><b>Empire</b> (20 to 45): borders meet, trade and pacts open, raids begin.</li>
            <li><b>War</b> (45 to 75): kingdoms fight for the Crown gates and the Throne.</li>
            <li><b>Reckoning</b> (75 to the end): the highest score wins if nobody won before.</li></ol>
            <p>Win by holding the Throne with 4 gates for 3 rounds, by holding 30 percent of the land, or by score at the end. Nobody is ever knocked out.</p>
            <p><button data-act="rules">📖 Read the rules</button> <small class="muted">New here? Start with "First 10 rounds".</small></p>
          </div>
          ${error ? `<p class="err">${esc(error)}</p>` : ''}
          <p><button class="primary big" data-act="start">Start local game</button></p>
          <div class="online">
            <h3>Play online</h3>
            ${h.online ? `<p><button data-act="host">Host online game</button> <input data-act="code" placeholder="Room code" maxlength="16" aria-label="Room code"> <button data-act="join">Join</button></p>` : '<p class="muted">Online play (room code, up to 10 browsers) is not in this build yet.</p>'}
          </div>
          <p class="alt"><a href="./monopoly.html">Play World Monopoly instead</a></p>
        </div>
      </section>
    </main>`;
  };

  const persist = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify({ seats, pace, timer, tips }));
    } catch {
      /* ignore */
    }
  };

  root.onclick = (e) => {
    const el = (e.target as Element).closest<HTMLElement>('[data-act]');
    if (!el) return;
    const i = Number(el.dataset.i);
    switch (el.dataset.act) {
      case 'rules':
        openRules(document.body, 'start');
        return;
      case 'kind':
        seats[i].kind = el.dataset.k as SeatKind;
        if (seats[i].kind === 'human' && /^Player \d+$|^You$/.test(seats[i].name) && seats.filter((s) => s.kind === 'human').length > 1) seats[i].name = `Player ${i + 1}`;
        break;
      case 'preset': {
        const p = el.dataset.p;
        seats.forEach((s, k) => {
          s.kind = p === 'party' ? 'human' : p === 'duo' ? (k === 0 || k === Math.floor(seats.length / 2) ? 'human' : 'bot') : k === 0 ? 'human' : 'bot';
          if (s.kind === 'human' && !s.name) s.name = `Player ${k + 1}`;
        });
        if (seats.filter((s) => s.kind === 'human').length > 1) seats.forEach((s, k) => s.name === 'You' && (s.name = `Player ${k + 1}`));
        break;
      }
      case 'resume':
        h.resume?.();
        return;
      case 'start': {
        const humans = seats.filter((s) => s.kind === 'human');
        if (!humans.length) {
          error = 'Make at least one seat human.';
          break;
        }
        if (seats.filter((s) => s.kind !== 'closed').length < 2) {
          error = 'Add at least one more realm (human or bot).';
          break;
        }
        persist();
        h.start(buildSetup(seats, homelands, pace, timer, tips, mapId));
        return;
      }
      case 'host':
        persist();
        h.online?.('host');
        return;
      case 'join': {
        const code = (root.querySelector<HTMLInputElement>('[data-act="code"]')?.value ?? '').trim();
        h.online?.('join', code);
        return;
      }
      default:
        return;
    }
    persist();
    draw();
  };
  root.onchange = (e) => {
    const el = e.target as HTMLInputElement & HTMLSelectElement;
    const i = Number(el.dataset.i);
    if (el.dataset.act === 'name') seats[i].name = el.value.trim().slice(0, 18) || `Player ${i + 1}`;
    else if (el.dataset.act === 'diff') seats[i].difficulty = el.value as Difficulty;
    else if (el.dataset.act === 'pace') pace = el.value as PaceId;
    else if (el.dataset.act === 'timer') timer = el.value ? Number(el.value) : null;
    else if (el.dataset.act === 'tips') tips = el.checked;
    else return;
    persist();
    if (el.dataset.act !== 'name') draw();
  };
  draw();
}

export function buildSetup(seats: SeatPlan[], homelands: string[], pace: PaceId, timer: number | null, tips: boolean, mapId: string): SetupResult {
  const setup: PlayerSetup[] = [];
  const usedNames = new Set<string>();
  seats.forEach((s, i) => {
    if (s.kind === 'closed') return;
    const look = realmLook(homelands[i], i);
    let name = s.kind === 'bot' ? look.name : s.name || `Player ${i + 1}`;
    while (usedNames.has(name)) name += '+';
    usedNames.add(name);
    setup.push({ name, kind: s.kind === 'human' ? 'human' : 'bot', difficulty: s.difficulty, realm: homelands[i] });
  });
  return {
    setup,
    seed: (Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) | 0,
    options: { pace, timer, tips, openLands: seats.some((s) => s.kind === 'closed'), mapId },
  };
}
