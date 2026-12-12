// Entry point of the war game page (index.html): setup screen, then the game screen.
import type { GameController } from '../controller';
import { CROWN_MAP, registerMap, normalizeMap } from '../data';
import { GameScreen } from './game';
import { LocalController, loadLocalSave } from './local';
import { renderSetup } from './setup';
import miniMap from '../../../tests/fixtures/war-mini-map.json';

// ONLINE HOOK (P6): the online package adds src/war/ui/online.ts. When the file exists, setup shows
// "Host online game" and "Join", and a #room= invite link or an unfinished hosted game opens the lobby on load.
// Uses its mountOnline(root, { mode, code, name, onGame, onExit }) and pendingOnline() exports.
type OnlineModule = {
  mountOnline?: (root: HTMLElement, o: { mode: 'host' | 'join' | 'resume'; code?: string; name?: string; onGame(c: GameController): void; onExit?(): void }) => unknown;
  pendingOnline?: () => { mode: 'join' | 'resume'; code: string } | null;
};
const onlineModules = import.meta.glob('./online.ts') as Record<string, () => Promise<OnlineModule>>;
const loadOnline: (() => Promise<OnlineModule>) | null = Object.values(onlineModules)[0] ?? null;

// Dev and test fallback: ?map=mini plays on the 4-realm test fixture.
const params = new URLSearchParams(location.search);
let mapId: string | undefined;
if (params.get('map') === 'mini' || !CROWN_MAP) {
  const m = normalizeMap(miniMap, 'mini');
  if (m) mapId = registerMap(m).map.id;
}

const app = document.getElementById('app')!;
let screen: GameScreen | null = null;

// A page reload (browser refresh, or the dev server reloading after a file change) used to drop the player on the
// setup screen mid-game, which looked like the game restarting. This tab-scoped flag remembers that a local game
// was on screen, so a reload goes straight back into it from the save. A new tab still shows setup with Continue.
const PLAYING_KEY = 'war-v3-playing';
const tabStore = (): Storage | null => {
  try {
    return sessionStorage;
  } catch {
    return null;
  }
};

function play(c: GameController, local = false) {
  if (local) tabStore()?.setItem(PLAYING_KEY, '1');
  else tabStore()?.removeItem(PLAYING_KEY);
  screen?.destroy();
  app.onclick = null;
  app.onchange = null;
  app.innerHTML = '';
  const holder = document.createElement('div');
  app.appendChild(holder);
  screen = new GameScreen(holder, c, () => showSetup());
  (window as unknown as { __war?: unknown }).__war = c;
}

function showSetup() {
  tabStore()?.removeItem(PLAYING_KEY);
  screen?.destroy();
  screen = null;
  const save = loadLocalSave();
  renderSetup(app, {
    mapId,
    start: ({ setup, seed, options }) => play(LocalController.create(setup, seed, options), true),
    resume: save ? () => play(new LocalController(save.state), true) : null,
    resumeInfo: save ? `round ${save.state.round}, ${save.state.players.filter((p) => p.kind === 'human').map((p) => p.name).join(', ')}, saved ${new Date(save.savedAt).toLocaleString()}` : null,
    online: loadOnline ? (mode, code) => void openOnline(mode, code) : null,
  });
}

async function openOnline(mode: 'host' | 'join' | 'resume', code?: string) {
  const mod = await loadOnline!();
  screen?.destroy();
  screen = null;
  app.onclick = null;
  app.onchange = null;
  await mod.mountOnline?.(app, { mode, code, onGame: play, onExit: showSetup });
}

async function boot() {
  const room = params.get('room');
  if (loadOnline) {
    if (room) return openOnline('join', room);
    const pending = (await loadOnline()).pendingOnline?.();
    if (pending) return openOnline(pending.mode, pending.code);
  }
  if (tabStore()?.getItem(PLAYING_KEY) === '1') {
    const save = loadLocalSave();
    if (save && !save.state.winner) return play(new LocalController(save.state), true);
  }
  showSetup();
}

void boot();
