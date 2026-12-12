// End-to-end check of the war game UI (local play): 1 human plus 9 bots, 5 rounds through the real UI, every
// panel opened, plus a 2-human hot-seat round. Not part of `npm test`. Uses Playwright (preinstalled Chromium,
// or set CHROME=/path/to/chrome). Starts its own vite dev server.
//   node scripts/war-e2e.mjs            screenshots to $SHOTS (default /mnt/project-files/design/screens or /tmp/war-shots)
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require('playwright'));
} catch {
  try {
    ({ chromium } = await import('playwright-core'));
  } catch {
    console.error('Playwright is not installed. Run: npm i --no-save playwright');
    process.exit(2);
  }
}

const PORT = 5199;
const BASE = `http://127.0.0.1:${PORT}/index.html`;
const SHOTS = process.env.SHOTS ?? (existsSync('/mnt/project-files/design') ? '/mnt/project-files/design/screens' : '/tmp/war-shots');
mkdirSync(SHOTS, { recursive: true });
const ROUNDS = Number(process.env.ROUNDS ?? 5);

const server = spawn('npx', ['vite', '--port', String(PORT), '--host', '127.0.0.1', '--strictPort'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 60; i++) {
  try {
    if ((await fetch(BASE)).ok) break;
  } catch {
    /* not up yet */
  }
  await sleep(250);
}
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME, args: ['--no-sandbox'] } : {});
const [W, H] = (process.env.VIEWPORT ?? '1440x900').split('x').map(Number);
const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: Number(process.env.DPR ?? 2) });

let failures = 0;
const check = (ok, what) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`);
  if (!ok) failures++;
};
const errors = [];
const page = await context.newPage();
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
const shot = (name) => page.screenshot({ path: `${SHOTS}/${name}.png` });

try {
  await page.goto(BASE);
  await page.evaluate(() => localStorage.clear());
  await page.goto(BASE);
  await page.waitForSelector('.war-setup');
  await page.click('[data-act="preset"][data-p="solo"]');
  check((await page.locator('.seat.human').count()) === 1, 'setup: one human seat');
  check((await page.locator('.seat.bot').count()) === 9, 'setup: nine bot seats');
  await shot('01-setup');
  await page.click('[data-act="start"]');
  await page.waitForSelector('svg.warmap');
  check((await page.locator('svg.warmap polygon.prov').count()) === 191, 'map: 191 provinces drawn');
  await page.waitForSelector('.res');
  await shot('02-round1-workers');

  // Round 1: workers on food and wood, build a hut, train a scout, move the Chief to claim land.
  await page.click('[data-act="laborPreset"][data-k="food"]');
  check((await page.locator('.flash:not(.bad)').count()) === 1, 'labor preset queued');
  await page.click('[data-act="tab"][data-t="province"]');
  await page.locator('[data-act="order"]', { hasText: 'Build' }).first().click();
  check((await page.locator('.flash:not(.bad)').count()) === 1, 'build order queued');
  const scout = page.locator('.opt', { hasText: 'Scout' }).locator('button:not([disabled])').first();
  if (await scout.count()) await scout.click();
  await shot('03-province-panel');
  await page.locator('[data-act="armyPick"]').first().click();
  await page.waitForSelector('svg.warmap .hl-move');
  await shot('04-army-targets');
  const target = await page.locator('svg.warmap polygon.prov.hl-move').first().getAttribute('data-id');
  await page.evaluate((id) => {
    const el = document.querySelector(`svg.warmap [data-id="${id}"]`);
    const r = el.getBoundingClientRect();
    const opts = { bubbles: true, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 };
    el.dispatchEvent(new PointerEvent('pointerdown', opts));
    el.dispatchEvent(new PointerEvent('pointerup', opts));
  }, target);
  await sleep(100);
  check((await page.locator('[data-act="tab"][data-t="orders"] .badge-n').count()) === 1, 'orders tab shows a count');
  await page.click('[data-act="tab"][data-t="orders"]');
  const orderCount = await page.locator('ol.orders li').count();
  check(orderCount >= 3, `orders listed (${orderCount})`);
  await shot('05-orders');

  for (const t of ['age', 'diplomacy', 'market', 'army', 'labor']) {
    await page.click(`[data-act="tab"][data-t="${t}"]`);
    check((await page.locator('.panel h2').count()) > 0, `panel opens: ${t}`);
    if (t === 'age' || t === 'diplomacy') await shot(`06-${t}`);
  }

  for (let r = 1; r <= ROUNDS; r++) {
    await page.click('[data-act="ready"]');
    await page.waitForSelector('.report', { timeout: 15000 });
    check(true, `round ${r} resolved, report shown`);
    if (r === 1) await shot('07-report');
    if (r === 4) await shot('08-winter-report');
    await page.click('[data-act="closeReport"]');
    await page.waitForSelector('.overlay[hidden]', { state: 'attached' });
    // Keep the economy going: farm or hut where possible.
    await page.click('[data-act="tab"][data-t="province"]');
    const b = page.locator('[data-act="order"]:not([disabled])', { hasText: 'Build' }).first();
    if (await b.count()) await b.click();
  }
  const round = await page.locator('.round b').textContent();
  check(Number(round) === ROUNDS + 1, `reached round ${ROUNDS + 1} (HUD shows ${round})`);
  await page.click('[data-act="zoomAll"]');
  await shot('09-whole-map');
  await page.click('[data-act="zoomHome"]');
  await shot('10-home-after-rounds');

  // Hot-seat: 2 humans, the pass screen appears between them.
  await page.evaluate(() => localStorage.clear());
  await page.goto(BASE);
  await page.click('[data-act="preset"][data-p="duo"]');
  await page.click('[data-act="start"]');
  await page.waitForSelector('.pass-card');
  check(true, 'hot-seat: pass screen before the first human');
  await shot('11-pass-screen');
  await page.click('[data-act="takeSeat"]');
  await page.click('[data-act="ready"]');
  await page.waitForSelector('.pass-card');
  check(true, 'hot-seat: pass screen before the second human');
  await page.click('[data-act="takeSeat"]');
  await page.click('[data-act="ready"]');
  await page.waitForSelector('.pass-card');
  await page.click('[data-act="takeSeat"]');
  await page.waitForSelector('.report');
  check((await page.locator('.round b').textContent()) === '2', 'hot-seat: round 2 after both humans were ready');

  // A reload in the same tab (refresh, or the dev server reloading) goes straight back into the game.
  await page.reload();
  await page.waitForSelector('.pass-card');
  check((await page.evaluate(() => window.__war?.fullState?.().round)) === 2 && (await page.locator('.war-setup').count()) === 0, 'reload mid-game returns to the same round, not setup');

  // A new tab shows the setup screen with the saved game offered.
  const tab = await context.newPage();
  await tab.goto(BASE);
  // boot() awaits the online module before drawing setup, so wait for the setup screen first.
  await tab.waitForSelector('[data-act="start"]');
  check((await tab.locator('[data-act="resume"]').count()) === 1, 'saved game can be continued');
  await tab.close();
} catch (err) {
  check(false, `unexpected: ${err.message}`);
  await shot('zz-failure').catch(() => {});
}

check(errors.length === 0, `no console errors${errors.length ? `: ${errors.slice(0, 5).join(' | ')}` : ''}`);
await browser.close();
server.kill();
console.log(failures ? `${failures} check(s) failed` : 'All war e2e checks passed');
process.exit(failures ? 1 : 0);
