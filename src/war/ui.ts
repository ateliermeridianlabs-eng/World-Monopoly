// Placeholder page while the v3 UI is rebuilt (the UI package replaces this file with src/war/ui/).
// It starts a local game against the engine so the build and the page stay alive.
import { CROWN_MAP } from './data';
import { createGame, viewFor } from './engine';

const app = document.getElementById('app')!;
let status = 'The new map is being generated.';
if (CROWN_MAP) {
  const s = createGame([{ name: 'You', kind: 'human' }], Date.now() | 0);
  const v = viewFor(s, s.players[0].id);
  status = `Engine ready: round ${v.round}, ${v.self.population} survivors, ${Object.keys(v.provinces).length} provinces on the map.`;
}
app.innerHTML = `<main style="font-family: system-ui, sans-serif; max-width: 40rem; margin: 4rem auto; padding: 0 1rem">
  <h1>World Civilizations</h1>
  <p>The game is being rebuilt: survival to empire to war, for up to 10 players.</p>
  <p>${status}</p>
  <p><a href="./monopoly.html">Play World Monopoly</a></p>
</main>`;
