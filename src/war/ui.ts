// Browser UI for the survival civilization game: setup screen, SVG world map, side panel.
// Hot-seat for people; bots move by themselves.
import { runBots } from './bot';
import {
  AGES, BUILDINGS, BUILDING_TYPES, GOODS, MAP_SIZE, NATIONS, NEUTRAL, PROVINCES, RESOURCES, SEA_ZONES, TECH_TRACKS, UNITS,
  UNIT_TYPES, WAR_RULES, isSea, nationById, provinceById, terrainOf, yieldOf, zoneById,
} from './data';
import {
  WarError, ageCheck, ageName, apply, buildCheck, buildingName, costText, createWar, currentPlayer, gatherRate, income,
  legalTargets, marketCheck, ownedProvinces, placeName, playerById, popCap, population, quote, recruitCheck, researchCheck,
  resourceUnlocked, score, unitsAt,
} from './engine';
import ART from './art-manifest.json';
import type { Action, BuildingType, Goods, PlayerSetup, Resource, TechTrack, Unit, UnitType, WarState } from './types';

const SAVE_KEY = 'world-civ-save-v2';
const R = WAR_RULES;
const app = document.getElementById('app')!;

// Art made with the Nano Banana prompts (docs/war/art-prompts.md), imported by scripts/import-war-art.mjs.
// art-manifest.json lists the files that exist; anything without art yet falls back to an emoji.
const hasArt = (dir: keyof typeof ART, id: string) => (ART[dir] as string[]).includes(id);
const UNIT_ART = new Set<UnitType>((Object.keys(UNITS) as UnitType[]).filter((t) => hasArt('units', t)));
const UNIT_EMOJI: Partial<Record<UnitType, string>> = {
  villager: '🧑‍🌾', clubman: '🪓', raft: '🛶', spearman: '🔱', archer: '🏹', galley: '⛵', swordsman: '⚔️', cavalry: '🐎', catapult: '🪨', frigate: '⛴️',
};
const BUILDING_EMOJI: Record<BuildingType, string> = {
  towncenter: '🏛️', house: '🏠', farm: '🌾', lumbercamp: '🪵', quarry: '🪨', dock: '⚓', barracks: '🛡️', mine: '⛏️', market: '⚖️',
  library: '📚', workshop: '🔨', factory: '🏭', extractor: '🛢️', airbase: '🛫', lab: '🔬',
};
// Own art when it exists, else the closest modern icon (dock uses the shipyard, library the lab).
const BUILDING_FALLBACK: Partial<Record<BuildingType, string>> = { dock: 'shipyard', library: 'lab' };
const BUILDING_ART: Partial<Record<BuildingType, string>> = Object.fromEntries(
  (Object.keys(BUILDING_EMOJI) as BuildingType[])
    .map((b) => [b, hasArt('buildings', b) ? b : BUILDING_FALLBACK[b]])
    .filter(([, f]) => f && hasArt('buildings', f)),
);
const RES_FILE: Record<string, string> = { food: 'food', wood: 'wood', stone: 'stone', pop: 'pop', money: 'money', oil: 'oil', gas: 'gas', metals: 'metals', rareEarths: 'rare-earths', research: 'research' };
const RES_ART: Partial<Record<string, string>> = Object.fromEntries(Object.entries(RES_FILE).filter(([, f]) => hasArt('resources', f)));
const RES_EMOJI: Record<string, string> = { food: '🍖', wood: '🪵', stone: '🪨', pop: '👥' };

const img = (src: string, alt = '') => `<img class="ico" src="${src}" alt="${alt}">`;
const unitSrc = (t: UnitType) => (UNIT_ART.has(t) ? `./war/units/${t}.webp` : null);
const unitIcon = (t: UnitType) => (UNIT_ART.has(t) ? img(unitSrc(t)!, UNITS[t].name) : `<span class="emo">${UNIT_EMOJI[t] ?? '•'}</span>`);
const resSrc = (r: string) => (RES_ART[r] ? `./war/resources/${RES_ART[r]}.webp` : null);
const resIcon = (r: string) => (RES_ART[r] ? img(resSrc(r)!) : `<span class="emo">${RES_EMOJI[r] ?? '•'}</span>`);
const EXTRACTOR_ART: Record<string, string> = { oil: 'oil-well', gas: 'gas-field' };
function buildingIcon(b: BuildingType, deposit: string | null): string {
  if (b === 'extractor' && deposit && EXTRACTOR_ART[deposit]) return img(`./war/buildings/${EXTRACTOR_ART[deposit]}.webp`);
  if (b === 'mine' && deposit === 'rareEarths') return img('./war/buildings/rare-earth-mine.webp');
  return BUILDING_ART[b] ? img(`./war/buildings/${BUILDING_ART[b]}.webp`) : `<span class="emo">${BUILDING_EMOJI[b]}</span>`;
}
const emblem = (nation: string) => `<img class="emblem" src="./war/emblems/${nation}.webp" alt="">`;

let state: WarState | null = load();
let selected: string | null = null;
let picked = new Set<number>();
let targets: string[] = [];
let tab: 'place' | 'progress' | 'market' | 'deals' | 'log' = 'place';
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
const ownerColor = (s: WarState, owner: string) => (owner === NEUTRAL ? null : nationById.get(playerById(s, owner)!.nation)!.color);
const capitalOf = (nation: string) => nationById.get(nation)!.capital;

// ---------- setup ----------

function renderSetup() {
  const saved = load();
  app.innerHTML = `
  <div class="war-setup">
    <div class="hero" style="background-image:url(./war/screens/title.webp)"><h1>World Civilizations</h1></div>
    <p class="sub">Start with a camp and four villagers. Gather food, wood and stone, build houses and farms, advance from the Stone Age to the Modern Age, and conquer the world with armies, navies and air forces.</p>
    <table class="nations">
      <thead><tr><th>Civilization</th><th>Starting camp</th><th>Played by</th></tr></thead>
      <tbody>
      ${NATIONS.map((n, i) => `<tr>
        <td>${emblem(n.id)}${n.name}</td>
        <td>${provinceById.get(n.capital)!.name}</td>
        <td><select data-nation="${n.id}">
          <option value="off"${i > 2 && i !== 5 ? ' selected' : ''}>Tribes (nobody)</option>
          <option value="human"${i === 5 ? ' selected' : ''}>Person</option>
          <option value="bot"${i <= 2 ? ' selected' : ''}>Bot</option>
        </select></td></tr>`).join('')}
      </tbody>
    </table>
    <label>Round limit <input id="limit" type="number" min="0" max="500" value="${R.victory.roundLimit}"> (0 = no limit)</label>
    <div class="row">
      <button id="start" class="primary">Start</button>
      ${saved && !saved.winner ? '<button id="resume">Continue saved game</button>' : ''}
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
      state = runBots(state);
      selected = capitalOf(currentPlayer(state).nation);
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
      selected = state.provinces[capitalOf(me.nation)].owner === me.id ? capitalOf(me.nation) : ownedProvinces(state, me.id)[0]?.id ?? null;
      toast = `${me.name}'s turn.`;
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
  if (!b.rounds && !b.defenderLost.length) return b.captured ? `${placeName(b.at)} is yours.` : '';
  return `Battle at ${placeName(b.at)}: ${b.won ? 'victory' : 'repelled'}${b.captured ? ', captured' : ''}. Lost ${b.attackerLost.length}, destroyed ${b.defenderLost.length}.`;
}

// ---------- map ----------

function tally(units: Unit[]): [UnitType, number][] {
  const counts = new Map<UnitType, number>();
  for (const u of units) counts.set(u.type, (counts.get(u.type) ?? 0) + 1);
  return [...counts];
}

function badge(units: Unit[]): string {
  return tally(units).map(([t, n]) => `<span class="chip">${unitIcon(t)}${n}</span>`).join(' ');
}

function svgBadge(units: Unit[], x: number, y: number, size: number): string {
  const items = tally(units).slice(0, 4);
  const w = size * 1.6;
  const x0 = x - (items.length * w) / 2;
  return items.map(([t, n], i) => {
    const cx = x0 + i * w;
    const src = unitSrc(t);
    const icon = src
      ? `<image href="${src}" x="${cx}" y="${y - size * 0.75}" width="${size}" height="${size}"/>`
      : `<text x="${cx + size / 2}" y="${y}" font-size="${size * 0.8}">${UNIT_EMOJI[t] ?? '•'}</text>`;
    return `${icon}<text class="count" x="${cx + size * 1.05}" y="${y + size * 0.2}" font-size="${size * 0.55}">${n}</text>`;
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
        const my = (w.label.y + e.label.y) / 2;
        seaLines.push(`<line class="lane" x1="${w.label.x}" y1="${w.label.y}" x2="0" y2="${my}"/><line class="lane" x1="${e.label.x}" y1="${e.label.y}" x2="${MAP_SIZE.width}" y2="${my}"/>`);
      } else seaLines.push(`<line class="lane" x1="${z.label.x}" y1="${z.label.y}" x2="${o.label.x}" y2="${o.label.y}"/>`);
    }
  }
  const provs = PROVINCES.map((p) => {
    const st = s.provinces[p.id];
    const col = ownerColor(s, st.owner);
    const tribe = st.owner === NEUTRAL && unitsAt(s, p.id).length > 0;
    const cls = ['prov', st.owner === NEUTRAL ? (tribe ? 'tribe' : 'wild') : '', selected === p.id ? 'sel' : '', tset.has(p.id) ? 'target' : '', st.owner === me.id ? 'mine' : ''].join(' ');
    return `<polygon class="${cls}" data-place="${p.id}" points="${p.poly.join(' ')}" style="fill:${col ?? (tribe ? '#8a7f6a' : '#c9c1ab')}"><title>${esc(p.name)}</title></polygon>`;
  }).join('');
  const labels = PROVINCES.map((p) => {
    const here = unitsAt(s, p.id);
    const st = s.provinces[p.id];
    const r = Math.max(0.35, Math.min(0.6, p.label.r * 0.45));
    const settled = st.buildings.includes('towncenter');
    const dep = p.deposit && resSrc(p.deposit);
    return `<g class="plabel" pointer-events="none">${p.capital || settled ? `<text class="cap" x="${p.label.x}" y="${p.label.y - r * 1.2}" font-size="${r * 1.3}">${settled ? '⌂' : '★'}</text>` : ''}
      ${here.length ? svgBadge(here, p.label.x, p.label.y + r * 0.4, r * 1.3) : ''}
      ${dep ? `<image href="${dep}" x="${p.label.x - r * 0.45}" y="${p.label.y + r * 0.75}" width="${r * 0.9}" height="${r * 0.9}" opacity="0.8"/>` : ''}</g>`;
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
  const res = RESOURCES.filter((r) => resourceUnlocked(me, r)).map((r) => {
    const net = inc.gross[r] - inc.upkeep[r];
    return `<span class="res" title="${R.resourceNames[r]}: +${inc.gross[r]} gathered, -${inc.upkeep[r]} used per turn">${resIcon(r)} ${me.res[r]} <small class="${net < 0 ? 'neg' : ''}">${net >= 0 ? '+' : ''}${net}</small></span>`;
  }).join('');
  const pop = population(s, me.id), cap = popCap(s, me.id);
  return `<header class="war-top">
    <span class="who">${emblem(me.nation)}<b>${esc(me.name)}</b> · ${ageName(me.age)} · Round ${s.round}${s.roundLimit ? `/${s.roundLimit}` : ''}</span>
    ${res}<span class="res" title="Population / limit. Build houses and town centers to raise the limit.">${resIcon('pop')} <span class="${pop >= cap ? 'neg' : ''}">${pop}/${cap}</span></span>
    <span class="res" title="Research points (+${inc.research} per turn)">${resIcon('research')} ${me.rp}</span>
    ${me.starving ? '<span class="warn">Starving</span>' : ''}${me.unpaid ? '<span class="warn">Army unpaid</span>' : ''}${me.noFuel ? '<span class="warn">Out of oil</span>' : ''}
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
  let body = '';
  if (isSea(selected)) {
    const z = zoneById.get(selected)!;
    body += `<h2>${esc(z.name)}</h2><p class="muted">Sea zone. Next to ${z.links.map(placeName).join(', ')}.</p>`;
  } else {
    const p = provinceById.get(selected)!;
    const st = s.provinces[p.id];
    const owner = st.owner === NEUTRAL ? (others.length ? 'Tribe' : 'Wild land') : playerById(s, st.owner)!.name;
    const y = yieldOf(p);
    body += `<h2>${p.id === capitalOf(me.nation) ? '★ ' : ''}${esc(p.name)}</h2>
      ${p.image ? `<img class="tile" src="./${p.image}" alt="">` : ''}
      <p class="muted">${owner} · ${nationById.get(p.nation)!.name} · ${{ plains: 'Plains', farmland: 'Farmland', metals: 'Ore hills', rareEarths: 'Crystal hills', oil: 'Oil land', gas: 'Gas land' }[terrainOf(p)]}${p.coast.length ? ` · coast: ${p.coast.map(placeName).join(', ')}` : ''}</p>
      <p>Each villager gathers: ${(Object.keys(y) as Resource[]).map((r) => `${resIcon(r)} ${resourceUnlocked(me, r) ? gatherRate(s, me, p, r) : `<span class="muted">(${ageName(R.resourceAge[r])})</span>`}`).join(' ')}</p>
      <p>Buildings: ${st.buildings.length ? st.buildings.map((b) => `${buildingIcon(b, p.deposit)} ${buildingName(b, p)}`).join(', ') : 'none'}</p>`;
    if (st.owner === me.id) {
      const builds = BUILDING_TYPES.filter((b) => BUILDINGS[b].age <= me.age).map((b) => ({ b, why: buildCheck(s, me, p.id, b) }))
        .filter(({ why }) => !why || /Costs|villager/.test(why));
      if (builds.length) body += `<h3>Build</h3><div class="btns">${builds.map(({ b, why }) => `<button data-build="${b}" ${why ? 'disabled' : ''} title="${esc(why ?? costText(BUILDINGS[b].cost))}">${buildingIcon(b, p.deposit)} ${buildingName(b, p)}<small>${costText(BUILDINGS[b].cost)}</small></button>`).join('')}</div>`;
      const rec = UNIT_TYPES.filter((t) => UNITS[t].age <= me.age).map((t) => ({ t, why: recruitCheck(s, me, p.id, t) }))
        .filter(({ why }) => !why || /Costs|Population/.test(why));
      if (rec.length) body += `<h3>Train</h3><div class="btns">${rec.map(({ t, why }) => `<button data-recruit="${t}" ${why ? 'disabled' : ''} title="${esc(why ?? '')}">${unitIcon(t)} ${UNITS[t].name}<small>${costText(UNITS[t].cost)}</small></button>`).join('')}</div>`;
    }
  }
  if (mine.length) {
    const vill = mine.filter((u) => UNITS[u.type].worker);
    body += `<h3>Your units</h3><div class="unit-list">${mine.map((u) => `<label class="${u.movesLeft ? '' : 'spent'}"><input type="checkbox" data-unit="${u.id}" ${picked.has(u.id) ? 'checked' : ''}> ${unitIcon(u.type)} ${UNITS[u.type].name}${u.hp > 1 ? ` (${u.hp} hp)` : ''}${u.job ? ` <small>gathering ${R.resourceNames[u.job].toLowerCase()}</small>` : ''} <small>${u.movesLeft} move${u.movesLeft === 1 ? '' : 's'}</small></label>`).join('')}</div>
      <div class="btns"><button data-act="pickall">Select all</button><button data-act="pickvill">Select villagers</button><button data-act="clear">Clear</button></div>`;
    const pickedVill = vill.filter((u) => picked.has(u.id));
    if (pickedVill.length && !isSea(selected)) {
      const p = provinceById.get(selected)!;
      const jobs = (Object.keys(yieldOf(p)) as Resource[]).filter((r) => resourceUnlocked(me, r));
      body += `<h3>Set job for ${pickedVill.length} villager${pickedVill.length > 1 ? 's' : ''}</h3><div class="btns">${jobs.map((r) => `<button data-job="${r}">${resIcon(r)} ${R.resourceNames[r]} <small>+${gatherRate(s, me, p, r)} each</small></button>`).join('')}</div>`;
    }
    if (picked.size) body += `<p class="hint">${targets.length ? `Click a <b>highlighted</b> place on the map to move there, claim it or attack it (${targets.length} options).` : 'No place this selection can move to.'}</p>`;
  }
  if (others.length) body += `<h3>Other forces</h3><p>${badge(others)}</p>`;
  return body;
}

function progressPanel(s: WarState): string {
  const me = currentPlayer(s);
  const next = AGES[me.age + 1];
  const why = ageCheck(s, me);
  const age = next
    ? `<div class="tech"><b>Next: ${next.name}</b> <button data-act="ageup" ${why ? 'disabled' : ''}>Advance</button>
       <div class="muted">Costs ${costText(next.cost)}${next.needs ? `. Needs ${Object.entries(next.needs).map(([b, n]) => `${n} ${BUILDINGS[b as BuildingType].name}`).join(', ')}` : ''}.${why ? ` ${esc(why)}` : ''}</div>
       <div class="muted">Unlocks: ${[...UNIT_TYPES.filter((t) => UNITS[t].age === me.age + 1).map((t) => UNITS[t].name), ...BUILDING_TYPES.filter((b) => BUILDINGS[b].age === me.age + 1).map((b) => BUILDINGS[b].name)].join(', ')}.</div></div>`
    : '<p>You have reached the last age.</p>';
  return `<h2>${ageName(me.age)}</h2>${age}
  <h3>Research</h3><p>Research points: <b>${me.rp}</b> (+${income(s, me.id).research} per turn; Libraries and Labs add more).</p>
  ${TECH_TRACKS.map((t: TechTrack) => {
    const w = researchCheck(me, t);
    const lvl = me.tech[t];
    return `<div class="tech"><b>${R.tech.tracks[t].name}</b> level ${lvl}/${R.tech.cost.length}
      ${lvl >= R.tech.cost.length ? '<small>maxed</small>' : `<button data-research="${t}" ${w ? 'disabled' : ''} title="${esc(w ?? '')}">Research (${R.tech.cost[lvl]} RP)</button>`}
      <div class="muted">${t === 'tools' ? 'Villagers gather more.' : 'Higher attack and defense.'}${w && !/Maxed/.test(w) ? ` ${esc(w)}` : ''}</div></div>`;
  }).join('')}`;
}

function marketPanel(s: WarState): string {
  const me = currentPlayer(s);
  const why = marketCheck(s, me);
  const goods = GOODS.filter((g) => resourceUnlocked(me, g));
  return `<h2>World market</h2>${why ? `<p class="warn">${esc(why)}</p>` : ''}
  <table class="market"><thead><tr><th>Good</th><th>Price</th><th>You have</th><th>Buy</th><th>Sell</th></tr></thead><tbody>
  ${goods.map((g) => `<tr><td>${resIcon(g)} ${R.resourceNames[g]}</td><td>$${s.prices[g].toFixed(1)}</td><td>${me.res[g]}</td>
    <td>${[5, 20].map((q) => `<button data-buy="${g}" data-qty="${q}" ${why ? 'disabled' : ''} title="$${quote(s, g, q, true)}">+${q}</button>`).join('')}</td>
    <td>${[5, 20].map((q) => `<button data-sell="${g}" data-qty="${q}" ${why || me.res[g] < q ? 'disabled' : ''} title="$${quote(s, g, q, false)}">-${q}</button>`).join('')}</td></tr>`).join('')}
  </tbody></table>
  <p class="muted">Buying pushes a price up, selling pushes it down; prices drift back each round. Selling gets ${Math.round(R.market.sellSpread * 100)}% of the price.</p>`;
}

function dealsPanel(s: WarState): string {
  const me = currentPlayer(s);
  const others = s.players.filter((p) => p.alive && p !== me);
  const incoming = s.deals.filter((d) => d.to === me.id);
  const opts = RESOURCES.filter((r) => resourceUnlocked(me, r)).map((r) => `<option value="${r}">${R.resourceNames[r]}</option>`).join('');
  return `<h2>Trade deals</h2>
  ${incoming.map((d) => `<div class="deal">${esc(playerById(s, d.from)!.name)} offers ${costText(d.give) || 'nothing'} for ${costText(d.get) || 'nothing'}
    <button data-answer="${d.id}" data-accept="1">Accept</button><button data-answer="${d.id}" data-accept="0">Decline</button></div>`).join('') || '<p class="muted">No offers waiting for you.</p>'}
  <h3>Make an offer</h3>
  <div class="offer">
    <label>To <select id="o-to">${others.map((p) => `<option value="${p.id}">${esc(p.name)}${p.bot ? ' (bot)' : ''}</option>`).join('')}</select></label>
    <label>Give <input id="o-gq" type="number" min="0" value="20"> <select id="o-gr">${opts}</select></label>
    <label>Get <input id="o-wq" type="number" min="0" value="10"> <select id="o-wr">${opts.replace('value="wood"', 'value="wood" selected')}</select></label>
    <button data-act="offer">Send offer</button>
  </div>
  <p class="muted">Bots accept when the deal is worth at least 10% more to them at market prices. People answer on their own turn.</p>
  <h3>Standings</h3><table class="market"><tr><th>Civilization</th><th>Age</th><th>Provinces</th><th>Pop</th><th>Score</th></tr>
  ${s.players.map((p) => `<tr class="${p.alive ? '' : 'dead'}"><td>${emblem(p.nation)}${esc(p.name)}${p.bot ? ' (bot)' : ''}</td><td>${AGES[p.age].name.replace(' Age', '')}</td><td>${ownedProvinces(s, p.id).length}</td><td>${population(s, p.id)}</td><td>${score(s, p.id)}</td></tr>`).join('')}</table>`;
}

function logPanel(s: WarState): string {
  return `<h2>Chronicle</h2><ol class="log">${s.log.slice(-60).reverse().map((l) => `<li>${esc(l)}</li>`).join('')}</ol>`;
}

function render() {
  if (!state) return renderSetup();
  const s = state;
  if (selected && !provinceById.has(selected) && !zoneById.has(selected)) selected = null;
  const panel = { place: placePanel, progress: progressPanel, market: marketPanel, deals: dealsPanel, log: logPanel }[tab](s);
  const me = currentPlayer(s);
  const label = { place: 'Selected', progress: 'Ages & research', market: 'Market', deals: 'Diplomacy', log: 'Log' };
  const tabs = (Object.keys(label) as (keyof typeof label)[]).map((t) => `<button class="tab ${tab === t ? 'on' : ''}" data-tab="${t}">${label[t]}${t === 'deals' && s.deals.some((d) => d.to === me.id) ? ' •' : ''}${t === 'progress' && !ageCheck(s, me) ? ' •' : ''}</button>`).join('');
  const lost = s.winner && playerById(s, s.winner)!.bot && s.players.some((p) => !p.bot);
  app.innerHTML = `${topBar(s)}
    ${s.winner ? `<div class="banner" style="background-image:linear-gradient(90deg,#000c,#0004),url(./war/screens/${lost ? 'defeat' : 'victory'}.webp)">${esc(playerById(s, s.winner)!.name)} wins by ${esc(s.winReason ?? '')}. <button data-act="new">New game</button></div>` : ''}
    ${toast ? `<div class="toast">${esc(toast)}</div>` : ''}
    <main class="war-main"><div class="map-wrap">${mapSvg(s)}</div><aside class="panel"><nav>${tabs}</nav><div class="panel-body">${panel}</div></aside></main>`;
}

// ---------- events ----------

app.addEventListener('click', (e) => {
  const el = (e.target as Element).closest<HTMLElement | SVGElement>('[data-place],[data-act],[data-tab],[data-build],[data-recruit],[data-research],[data-buy],[data-sell],[data-answer],[data-job]');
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
  if (d.build && selected) return act({ type: 'build', province: selected, building: d.build as BuildingType });
  if (d.recruit && selected) return act({ type: 'recruit', province: selected, unit: d.recruit as UnitType });
  if (d.job) {
    const ids = [...picked].filter((id) => state!.units.find((u) => u.id === id && UNITS[u.type].worker));
    picked.clear();
    targets = [];
    return act({ type: 'assign', units: ids, job: d.job as Resource });
  }
  if (d.research) return act({ type: 'research', track: d.research as TechTrack });
  if (d.buy) return act({ type: 'buy', good: d.buy as Goods, qty: Number(d.qty) });
  if (d.sell) return act({ type: 'sell', good: d.sell as Goods, qty: Number(d.qty) });
  if (d.answer) return act({ type: 'answer', deal: Number(d.answer), accept: d.accept === '1' });
  const mineHere = () => unitsAt(state!, selected!).filter((u) => u.owner === currentPlayer(state!).id);
  switch (d.act) {
    case 'end': return act({ type: 'endTurn' });
    case 'ageup': return act({ type: 'ageUp' });
    case 'menu': case 'new': state = null; selected = null; return render();
    case 'pickall': case 'pickvill':
      for (const u of mineHere()) if (d.act === 'pickall' || UNITS[u.type].worker) picked.add(u.id);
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
