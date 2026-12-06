// Browser UI for the war game: setup screen, SVG world map, side panel. Hot-seat for people, bots move by themselves.
import { runBots } from './bot';
import {
  BUILDINGS, BUILDING_TYPES, GOODS, MAP_SIZE, NATIONS, NEUTRAL, PROVINCES, SEA_ZONES, TECH_TRACKS, UNITS, UNIT_TYPES,
  WAR_RULES, isSea, nationById, provinceById, zoneById,
} from './data';
import {
  WarError, apply, blockaded, canPlace, costText, createWar, currentPlayer, gdpOf, income, legalTargets, placeName,
  playerById, quote, recruitCheck, researchCost, score, unitsAt, worldGdp,
} from './engine';
import type { Action, BuildingType, Goods, PlayerSetup, Unit, UnitType, WarState } from './types';

const SAVE_KEY = 'world-war-save-v1';
const R = WAR_RULES;
const app = document.getElementById('app')!;

// Art made with the Nano Banana prompts (docs/war/art-prompts.md), imported by scripts/import-war-art.mjs.
const ART = (t: UnitType) => `./war/units/${t}.webp`;
const unitIcon = (t: UnitType) => `<img class="ico" src="${ART(t)}" alt="${UNITS[t].name}">`;
const RES_FILE: Record<string, string> = { money: 'money', oil: 'oil', gas: 'gas', metals: 'metals', rareEarths: 'rare-earths', research: 'research' };
const resSrc = (r: string) => `./war/resources/${RES_FILE[r]}.webp`;
const resIcon = (r: string) => `<img class="ico" src="${resSrc(r)}" alt="">`;
const EXTRACTOR_ART: Record<string, string> = { oil: 'oil-well', gas: 'gas-field', metals: 'mine', rareEarths: 'rare-earth-mine' };
const buildingIcon = (b: BuildingType, deposit: string | null) =>
  `<img class="ico" src="./war/buildings/${b === 'extractor' ? EXTRACTOR_ART[deposit ?? 'metals'] : b}.webp" alt="">`;
const emblem = (nation: string) => `<img class="emblem" src="./war/emblems/${nation}.webp" alt="">`;

let state: WarState | null = load();
let selected: string | null = null;
let picked = new Set<number>();
let targets: string[] = [];
let tab: 'place' | 'market' | 'research' | 'deals' | 'log' = 'place';
let toast = '';

function load(): WarState | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    return raw ? (JSON.parse(raw) as WarState) : null;
  } catch {
    return null;
  }
}
function save() {
  if (state) localStorage.setItem(SAVE_KEY, JSON.stringify(state));
}

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const ownerColor = (s: WarState, owner: string) => {
  if (owner === NEUTRAL) return null;
  return nationById.get(playerById(s, owner)!.nation)!.color;
};

// ---------- setup ----------

function renderSetup() {
  const saved = load();
  app.innerHTML = `
  <div class="war-setup">
    <div class="hero" style="background-image:url(./war/screens/title.webp)"><h1>World War: Strategy</h1></div>
    <p class="sub">Run a country: build its economy, mine and drill, trade on the world market, research weapons, then win with armies, navies and air power.</p>
    <table class="nations">
      <thead><tr><th>Nation</th><th>Capital</th><th>Controlled by</th></tr></thead>
      <tbody>
      ${NATIONS.map((n, i) => `<tr>
        <td>${emblem(n.id)}<span class="swatch" style="background:${n.color}"></span>${n.name}</td>
        <td>${provinceById.get(n.capital)!.name}</td>
        <td><select data-nation="${n.id}">
          <option value="off"${i > 2 ? ' selected' : ''}>Neutral</option>
          <option value="human"${i === 5 ? ' selected' : ''}>Person</option>
          <option value="bot"${i <= 2 ? ' selected' : ''}>Bot</option>
        </select></td></tr>`).join('')}
      </tbody>
    </table>
    <label>Round limit <input id="limit" type="number" min="0" max="200" value="${R.victory.roundLimit}"> (0 = no limit)</label>
    <div class="row">
      <button id="start" class="primary">Start war</button>
      ${saved && !saved.winner ? '<button id="resume">Continue saved war</button>' : ''}
      <a class="alt" href="./monopoly.html">Play the old Monopoly mode</a>
    </div>
    <p class="err" id="err"></p>
  </div>`;
  document.getElementById('start')!.onclick = () => {
    const setup: PlayerSetup[] = [];
    app.querySelectorAll<HTMLSelectElement>('select[data-nation]').forEach((sel) => {
      if (sel.value === 'off') return;
      const n = nationById.get(sel.dataset.nation!)!;
      setup.push({ name: n.name, nation: n.id, bot: sel.value === 'bot' });
    });
    try {
      const limit = Number((document.getElementById('limit') as HTMLInputElement).value) || 0;
      state = createWar(setup, (Math.random() * 2 ** 31) | 0, limit);
      selected = provinceById.get(nationById.get(setup.find((p) => !p.bot)?.nation ?? setup[0].nation)!.capital)!.id;
      state = runBots(state);
      save();
      render();
    } catch (e) {
      document.getElementById('err')!.textContent = (e as Error).message;
    }
  };
  const resume = document.getElementById('resume');
  if (resume) resume.onclick = () => { state = saved; render(); };
}

// ---------- actions ----------

function act(a: Action) {
  if (!state) return;
  try {
    state = apply(state, a);
    toast = state.lastBattle ? battleText() : '';
    if (a.type === 'endTurn') {
      state = runBots(state);
      picked.clear();
      targets = [];
      const me = currentPlayer(state);
      selected = provinceById.get(nationById.get(me.nation)!.capital)!.id;
      if (state.lastBattle === null) toast = `${me.name}'s turn.`;
    }
    save();
  } catch (e) {
    if (!(e instanceof WarError)) throw e;
    toast = e.message;
  }
  if (a.type === 'move') {
    picked.clear();
    targets = [];
  }
  render();
}

function battleText(): string {
  const b = state!.lastBattle!;
  return `Battle at ${placeName(b.at)}: ${b.won ? 'victory' : 'repelled'}${b.captured ? ', captured' : ''}. Lost ${b.attackerLost.length}, destroyed ${b.defenderLost.length}.`;
}

// ---------- map ----------

function tally(units: Unit[]): [UnitType, number][] {
  const counts = new Map<UnitType, number>();
  for (const u of units) counts.set(u.type, (counts.get(u.type) ?? 0) + 1);
  return [...counts];
}

/** Text badge for HTML panels. */
function badge(units: Unit[]): string {
  return tally(units).map(([t, n]) => `<span class="chip">${unitIcon(t)}${n}</span>`).join(' ');
}

/** Row of unit icons with counts, centered on (x, y), for the SVG map. */
function svgBadge(units: Unit[], x: number, y: number, size: number): string {
  const items = tally(units);
  const w = size * 1.6;
  const x0 = x - (items.length * w) / 2;
  return items.map(([t, n], i) => {
    const cx = x0 + i * w;
    const icon = `<image href="${ART(t)}" x="${cx}" y="${y - size * 0.75}" width="${size}" height="${size}"/>`;
    return `${icon}<text class="count" x="${cx + size * 1.15}" y="${y + size * 0.2}" font-size="${size * 0.55}">${n}</text>`;
  }).join('');
}

function mapSvg(s: WarState): string {
  const me = currentPlayer(s);
  const tset = new Set(targets);
  const seaLines: string[] = [];
  const done = new Set<string>();
  for (const z of SEA_ZONES) {
    for (const l of z.links) {
      const key = [z.id, l].sort().join('|');
      if (done.has(key)) continue;
      done.add(key);
      const o = zoneById.get(l)!;
      if (Math.abs(o.label.x - z.label.x) > MAP_SIZE.width / 2) {
        const [w, e] = z.label.x < o.label.x ? [z, o] : [o, z];
        seaLines.push(`<line class="lane" x1="${w.label.x}" y1="${w.label.y}" x2="0" y2="${(w.label.y + e.label.y) / 2}"/><line class="lane" x1="${e.label.x}" y1="${e.label.y}" x2="${MAP_SIZE.width}" y2="${(w.label.y + e.label.y) / 2}"/>`);
      } else seaLines.push(`<line class="lane" x1="${z.label.x}" y1="${z.label.y}" x2="${o.label.x}" y2="${o.label.y}"/>`);
    }
  }
  const provs = PROVINCES.map((p) => {
    const st = s.provinces[p.id];
    const col = ownerColor(s, st.owner);
    const cls = ['prov', st.owner === NEUTRAL ? 'neutral' : '', selected === p.id ? 'sel' : '', tset.has(p.id) ? 'target' : '', st.owner === me.id ? 'mine' : ''].join(' ');
    const fill = col ?? '#cfc8b8';
    return `<polygon class="${cls}" data-place="${p.id}" points="${p.poly.join(' ')}" style="fill:${fill}"><title>${esc(p.name)}</title></polygon>`;
  }).join('');
  const labels = PROVINCES.map((p) => {
    const here = unitsAt(s, p.id);
    const r = Math.max(0.35, Math.min(0.6, p.label.r * 0.45));
    return `<g class="plabel" pointer-events="none">${p.capital ? `<text class="cap" x="${p.label.x}" y="${p.label.y - r * 1.2}" font-size="${r * 1.3}">★</text>` : ''}
      ${here.length ? svgBadge(here, p.label.x, p.label.y + r * 0.4, r * 1.3) : ''}
      ${p.deposit ? `<image href="${resSrc(p.deposit)}" x="${p.label.x - r * 0.45}" y="${p.label.y + r * 0.75}" width="${r * 0.9}" height="${r * 0.9}" opacity="${s.provinces[p.id].buildings.includes('extractor') ? 1 : 0.55}"/>` : ''}</g>`;
  }).join('');
  const seas = SEA_ZONES.map((z) => {
    const here = unitsAt(s, z.id);
    const cls = ['sea', selected === z.id ? 'sel' : '', tset.has(z.id) ? 'target' : ''].join(' ');
    const owners = [...new Set(here.map((u) => u.owner))];
    const ring = owners.length ? ownerColor(s, owners[0]) ?? '#888' : 'transparent';
    return `<g class="${cls}" data-place="${z.id}"><circle cx="${z.label.x}" cy="${z.label.y}" r="1.5" style="stroke:${ring}"/>
      <text class="sea-name" x="${z.label.x}" y="${z.label.y - 0.3}" font-size="0.5">${esc(z.name)}</text>
      ${here.length ? svgBadge(here, z.label.x, z.label.y + 0.7, 0.7) : ''}</g>`;
  }).join('');
  return `<svg class="war-map" viewBox="0 0 ${MAP_SIZE.width} ${MAP_SIZE.height}" preserveAspectRatio="xMidYMid meet">
    <rect class="ocean" x="0" y="0" width="${MAP_SIZE.width}" height="${MAP_SIZE.height}"/>
    <image href="./war/screens/ocean.webp" x="0" y="0" width="${MAP_SIZE.width}" height="${MAP_SIZE.height}" preserveAspectRatio="xMidYMid slice" opacity="0.85"/>
    ${seaLines.join('')}${provs}${labels}${seas}</svg>`;
}

// ---------- panels ----------

function topBar(s: WarState): string {
  const me = currentPlayer(s);
  const inc = income(s, me.id);
  const share = Math.round((gdpOf(s, me.id) / worldGdp(s)) * 100);
  const res = (['money', ...GOODS] as const).map((r) => {
    const net = inc.gross[r] - inc.upkeep[r];
    return `<span class="res" title="${R.resourceNames[r]}: income ${inc.gross[r]}, upkeep ${inc.upkeep[r]}">${resIcon(r)} ${me.res[r]} <small class="${net < 0 ? 'neg' : ''}">${net >= 0 ? '+' : ''}${net}</small></span>`;
  }).join('');
  return `<header class="war-top">
    <span class="who">${emblem(me.nation)}<b>${esc(me.name)}</b> · Round ${s.round}${s.roundLimit ? `/${s.roundLimit}` : ''}</span>
    ${res}<span class="res" title="Research points (+${inc.research} per turn)">${resIcon('research')} ${me.rp}</span>
    <span class="res" title="Share of world GDP. Hold ${Math.round(R.victory.economicShare * 100)}% for ${R.victory.economicTurns} turns to win.">📈 ${share}%</span>
    ${me.unpaid ? '<span class="warn">Army unpaid</span>' : ''}${me.noFuel ? '<span class="warn">Out of oil</span>' : ''}${blockaded(s, me) ? '<span class="warn">Blockaded</span>' : ''}
    <span class="spacer"></span>
    <button data-act="menu">Menu</button>
    <button class="primary" data-act="end">End turn</button>
  </header>`;
}

function placePanel(s: WarState): string {
  if (!selected) return '<p>Click a province or sea zone on the map.</p>';
  const me = currentPlayer(s);
  const here = unitsAt(s, selected);
  const mine = here.filter((u) => u.owner === me.id);
  const others = here.filter((u) => u.owner !== me.id);
  let head = '';
  let body = '';
  if (isSea(selected)) {
    const z = zoneById.get(selected)!;
    head = `<h2>${esc(z.name)}</h2><p class="muted">Sea zone. Borders ${z.links.map(placeName).join(', ')}.</p>`;
  } else {
    const p = provinceById.get(selected)!;
    const st = s.provinces[p.id];
    const owner = st.owner === NEUTRAL ? 'Neutral' : playerById(s, st.owner)!.name;
    head = `<h2>${p.capital ? '★ ' : ''}${esc(p.name)}</h2>
      ${p.image ? `<img class="tile" src="./${p.image}" alt="">` : ''}
      <p class="muted">${owner} · ${nationById.get(p.nation)!.name} · ${p.kind === 'city' ? 'City' : 'Rural'}${p.deposit ? ` · deposit: ${R.resourceNames[p.deposit]}` : ''}${p.coast.length ? ` · coast: ${p.coast.map(placeName).join(', ')}` : ''}</p>
      <p>Buildings: ${st.buildings.length ? st.buildings.map((b) => `${buildingIcon(b, p.deposit)} ${b === 'extractor' && p.deposit ? BUILDINGS.extractor.names![p.deposit] : BUILDINGS[b].name}`).join(', ') : 'none'}</p>`;
    if (st.owner === me.id) {
      const builds = BUILDING_TYPES.filter((b) => canPlace(p, b) && !st.buildings.includes(b));
      body += builds.length ? `<h3>Build</h3><div class="btns">${builds.map((b) => `<button data-build="${b}" title="${costText(BUILDINGS[b].cost)}">${buildingIcon(b, p.deposit)} ${b === 'extractor' && p.deposit ? BUILDINGS.extractor.names![p.deposit] : BUILDINGS[b].name}<small>${costText(BUILDINGS[b].cost)}</small></button>`).join('')}</div>` : '';
      const rec = UNIT_TYPES.map((t) => ({ t, why: recruitCheck(s, me, p.id, t) })).filter((x) => x.why === null || /Costs/.test(x.why));
      body += rec.length ? `<h3>Recruit</h3><div class="btns">${rec.map(({ t, why }) => `<button data-recruit="${t}" ${why ? 'disabled' : ''} title="${esc(why ?? '')}">${unitIcon(t)} ${UNITS[t].name}<small>${costText(UNITS[t].cost)}</small></button>`).join('')}</div>` : '';
    }
  }
  if (mine.length) {
    body += `<h3>Your units</h3><div class="unit-list">${mine.map((u) => `<label class="${u.movesLeft ? '' : 'spent'}"><input type="checkbox" data-unit="${u.id}" ${picked.has(u.id) ? 'checked' : ''} ${u.movesLeft ? '' : 'disabled'}> ${unitIcon(u.type)} ${UNITS[u.type].name}${u.hp > 1 ? ` (${u.hp} hp)` : ''} <small>${u.movesLeft} move${u.movesLeft === 1 ? '' : 's'}</small></label>`).join('')}</div>
      <div class="btns"><button data-act="pickall">Select all ready</button><button data-act="clear">Clear</button></div>
      ${picked.size ? `<p class="hint">${targets.length ? `Click a <b>highlighted</b> place on the map to move or attack (${targets.length} options).` : 'No legal destination for this selection.'}</p>` : ''}`;
  }
  if (others.length) body += `<h3>Other forces</h3><p>${badge(others)}</p>`;
  return head + body;
}

function marketPanel(s: WarState): string {
  const me = currentPlayer(s);
  const blocked = blockaded(s, me);
  return `<h2>World market</h2>${blocked ? '<p class="warn">Your coasts are blockaded. Break the blockade with warships to trade.</p>' : ''}
  <table class="market"><thead><tr><th>Good</th><th>Price</th><th>You have</th><th>Buy</th><th>Sell</th></tr></thead><tbody>
  ${GOODS.map((g) => `<tr><td>${resIcon(g)} ${R.resourceNames[g]}</td><td>$${s.prices[g].toFixed(1)}</td><td>${me.res[g]}</td>
    <td>${[1, 5].map((q) => `<button data-buy="${g}" data-qty="${q}" ${blocked ? 'disabled' : ''} title="$${quote(s, g, q, true)}B">+${q}</button>`).join('')}</td>
    <td>${[1, 5].map((q) => `<button data-sell="${g}" data-qty="${q}" ${blocked || me.res[g] < q ? 'disabled' : ''} title="$${quote(s, g, q, false)}B">-${q}</button>`).join('')}</td></tr>`).join('')}
  </tbody></table>
  <p class="muted">Buying pushes a price up, selling pushes it down; prices drift back each round. You get ${Math.round(R.market.sellSpread * 100)}% of the price when selling.</p>`;
}

function researchPanel(s: WarState): string {
  const me = currentPlayer(s);
  return `<h2>Research</h2><p>Research points: <b>${me.rp}</b> (+${income(s, me.id).research} per turn; build Research labs for more).</p>
  ${TECH_TRACKS.map((t) => {
    const c = researchCost(me, t);
    const unlocks = UNIT_TYPES.filter((u) => UNITS[u].tech?.[t]).map((u) => `${UNITS[u].name} at ${UNITS[u].tech![t]}`).join(', ');
    return `<div class="tech"><b>${R.tech.tracks[t].name}</b> level ${me.tech[t]}/${R.tech.cost.length}
      ${c === null ? '<small>maxed</small>' : `<button data-research="${t}" ${me.rp < c ? 'disabled' : ''}>Research (${c} RP)</button>`}
      <div class="muted">${t === 'industry' ? 'More output from extractors and factories.' : 'Higher attack and defense.'}${unlocks ? ` Unlocks: ${unlocks}.` : ''}</div></div>`;
  }).join('')}`;
}

function dealsPanel(s: WarState): string {
  const me = currentPlayer(s);
  const others = s.players.filter((p) => p.alive && p !== me);
  const incoming = s.deals.filter((d) => d.to === me.id);
  const opts = (['money', ...GOODS] as const).map((r) => `<option value="${r}">${R.resourceNames[r]}</option>`).join('');
  return `<h2>Trade deals</h2>
  ${incoming.map((d) => `<div class="deal">${esc(playerById(s, d.from)!.name)} offers ${costText(d.give) || 'nothing'} for ${costText(d.get) || 'nothing'}
    <button data-answer="${d.id}" data-accept="1">Accept</button><button data-answer="${d.id}" data-accept="0">Decline</button></div>`).join('') || '<p class="muted">No offers waiting for you.</p>'}
  <h3>Make an offer</h3>
  <div class="offer">
    <label>To <select id="o-to">${others.map((p) => `<option value="${p.id}">${esc(p.name)}${p.bot ? ' (bot)' : ''}</option>`).join('')}</select></label>
    <label>Give <input id="o-gq" type="number" min="0" value="10"> <select id="o-gr">${opts}</select></label>
    <label>Get <input id="o-wq" type="number" min="0" value="2"> <select id="o-wr">${opts.replace('value="oil"', 'value="oil" selected')}</select></label>
    <button data-act="offer">Send offer</button>
  </div>
  <p class="muted">Bots accept when the deal is worth at least 10% more to them at market prices. People answer on their own turn.</p>
  <h3>Standings</h3><table class="market"><tr><th>Nation</th><th>Provinces</th><th>GDP</th><th>Score</th></tr>
  ${s.players.map((p) => `<tr class="${p.alive ? '' : 'dead'}"><td>${emblem(p.nation)}${esc(p.name)}${p.bot ? ' (bot)' : ''}</td><td>${Object.values(s.provinces).filter((x) => x.owner === p.id).length}</td><td>${gdpOf(s, p.id)}</td><td>${score(s, p.id)}</td></tr>`).join('')}</table>`;
}

function logPanel(s: WarState): string {
  return `<h2>War log</h2><ol class="log">${s.log.slice(-60).reverse().map((l) => `<li>${esc(l)}</li>`).join('')}</ol>`;
}

function render() {
  if (!state) return renderSetup();
  const s = state;
  if (selected && !provinceById.has(selected) && !zoneById.has(selected)) selected = null;
  const panel = { place: placePanel, market: marketPanel, research: researchPanel, deals: dealsPanel, log: logPanel }[tab](s);
  const tabs = (['place', 'market', 'research', 'deals', 'log'] as const).map((t) => `<button class="tab ${tab === t ? 'on' : ''}" data-tab="${t}">${{ place: 'Selected', market: 'Market', research: 'Research', deals: 'Diplomacy', log: 'Log' }[t]}${t === 'deals' && s.deals.some((d) => d.to === currentPlayer(s).id) ? ' •' : ''}</button>`).join('');
  app.innerHTML = `${topBar(s)}
    ${s.winner ? `<div class="banner" style="background-image:linear-gradient(90deg,#000c,#0004),url(./war/screens/${playerById(s, s.winner)!.bot && s.players.some((p) => !p.bot) ? 'defeat' : 'victory'}.webp)">${esc(playerById(s, s.winner)!.name)} wins by ${esc(s.winReason ?? '')}. <button data-act="new">New war</button></div>` : ''}
    ${toast ? `<div class="toast">${esc(toast)}</div>` : ''}
    <main class="war-main"><div class="map-wrap">${mapSvg(s)}</div><aside class="panel"><nav>${tabs}</nav><div class="panel-body">${panel}</div></aside></main>`;
}

// ---------- events ----------

app.addEventListener('click', (e) => {
  const el = (e.target as Element).closest<HTMLElement | SVGElement>('[data-place],[data-act],[data-tab],[data-build],[data-recruit],[data-research],[data-buy],[data-sell],[data-answer]');
  if (!el || !state) return;
  const d = (el as HTMLElement).dataset;
  if (d.place) {
    if (targets.includes(d.place) && picked.size) return act({ type: 'move', units: [...picked], to: d.place });
    selected = d.place;
    picked.clear();
    targets = [];
    tab = 'place';
    toast = '';
    return render();
  }
  if (d.tab) { tab = d.tab as typeof tab; return render(); }
  if (d.build && selected) return act({ type: 'build', province: selected, building: d.build as never });
  if (d.recruit && selected) return act({ type: 'recruit', province: selected, unit: d.recruit as UnitType });
  if (d.research) return act({ type: 'research', track: d.research as never });
  if (d.buy) return act({ type: 'buy', good: d.buy as Goods, qty: Number(d.qty) });
  if (d.sell) return act({ type: 'sell', good: d.sell as Goods, qty: Number(d.qty) });
  if (d.answer) return act({ type: 'answer', deal: Number(d.answer), accept: d.accept === '1' });
  switch (d.act) {
    case 'end': return act({ type: 'endTurn' });
    case 'menu': case 'new': state = null; selected = null; return render();
    case 'pickall':
      for (const u of unitsAt(state, selected!)) if (u.owner === currentPlayer(state).id && u.movesLeft > 0) picked.add(u.id);
      targets = legalTargets(state, [...picked]);
      return render();
    case 'clear': picked.clear(); targets = []; return render();
    case 'offer': {
      const v = (id: string) => (document.getElementById(id) as HTMLInputElement).value;
      return act({ type: 'offer', to: v('o-to'), give: { [v('o-gr')]: Number(v('o-gq')) }, get: { [v('o-wr')]: Number(v('o-wq')) } });
    }
  }
});

app.addEventListener('change', (e) => {
  const el = e.target as HTMLInputElement;
  if (!el.dataset.unit || !state) return;
  const id = Number(el.dataset.unit);
  if (el.checked) picked.add(id);
  else picked.delete(id);
  targets = legalTargets(state, [...picked]);
  render();
});

render();
