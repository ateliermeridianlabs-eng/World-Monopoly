// Side panels: province, army, labor, age and research, diplomacy, market, orders. Each returns HTML with
// data-act attributes; game.ts handles every click in one delegated listener.
import { AGES, BUILDINGS, BUILDING_TYPES, ECONOMY, GOODS, REALM_EDGES, RESOURCES, TECH_TRACKS, UNITS, WAR, mapIndex } from '../data';
import {
  ageCost, allocateLabor, battleOdds, batchSize, claimCost, command, commandUsed, crews, crewsBusy, landmarkRounds, marketCheck,
  quote, researchCost, slotsIn, trainingRounds, unitCost, unitStrength, yieldPer,
} from '../engine';
import { ownedBuildings, peopleCount } from '../engine/economy';
import { NEUTRAL } from '../types';
import type { BuildingType, Order, PlayerView, Resource, Stock, TechTrack, Unit, WarState } from '../types';
import { BUILDING_EMOJI, buildingIcon, landmarkIcon, resIcon, tribeIcon, unitIcon } from './art';
import { esc, plural, signed } from './dom';
import { ageName, ageTitle, chip, costHtml, describeOrder, placeName, playerName, resName, unlockedResources } from './helpers';
import { TERRAIN_NAME } from './map';
import { edgeBadge, realmLook } from './realms';

export interface PanelCtx {
  v: PlayerView;
  vs: WarState;
  orders: Order[];
  /** Stock left after the queued orders reserve their costs. */
  stock: Stock;
  /** Why this extra order would be refused after the queued ones, or null. */
  why: (o: Order) => string | null;
  selected: string | null;
  army: { at: string; ids: number[] } | null;
  /** Attack odds for the hovered or chosen target, filled by game.ts. */
  dealDraft: { target: string; giveRes: Resource; giveQty: number; getRes: Resource; getQty: number; pact: boolean };
}

const btn = (act: string, label: string, data: Record<string, string | number> = {}, opts: { disabled?: string | null; cls?: string; title?: string } = {}) => {
  const attrs = Object.entries(data).map(([k, val]) => ` data-${k}="${esc(val)}"`).join('');
  const dis = opts.disabled ? ` disabled title="${esc(opts.disabled)}"` : opts.title ? ` title="${esc(opts.title)}"` : '';
  return `<button class="${opts.cls ?? ''}" data-act="${act}"${attrs}${dis}>${label}</button>`;
};

// ---------- province ----------

export function provincePanel(c: PanelCtx): string {
  const { v, vs } = c;
  const id = c.selected;
  if (!id) return `<div class="empty">Click a province on the map to see it here.</div>`;
  const idx = mapIndex(v.mapId);
  const sea = idx.sea.get(id);
  if (sea) return seaPanel(c, id);
  const def = idx.province.get(id);
  if (!def) return '';
  const pv = v.provinces[id];
  const mine = pv?.owner === v.me;
  const known = pv?.owner !== undefined;
  const owner = pv?.owner;
  const out: string[] = [];
  out.push(`<h2>${esc(def.name)} ${def.capital ? '<span class="tag">capital</span>' : ''}</h2>`);
  const variant = pv?.variant ? { riverPlains: 'River plains: +1 food per worker', gameForest: 'Game forest: +1 food per worker', richOre: 'Rich ore: +1 metal per worker' }[pv.variant] : '';
  out.push(`<p class="muted">${esc(TERRAIN_NAME[def.terrain])} · ${esc(def.region === 'homeland' ? 'Homeland' : def.region === 'march' ? 'Wild march' : def.region === 'gate' ? 'Crown gate' : def.region === 'isle' ? 'Isle (by sea only)' : 'The Throne')}${def.defense ? ` · defense +${def.defense}` : ''}</p>`);
  if (variant) out.push(`<p class="good">${esc(variant)}</p>`);
  if (!known) {
    out.push('<p>Unexplored. Send a scout to see what is here.</p>');
    return out.join('');
  }
  out.push(`<p>Owner: ${owner === NEUTRAL ? '<b>Wild land</b>' : chip(v, owner!)}${pv.visible ? '' : ' <span class="muted">(last seen)</span>'}</p>`);

  // Yields per worker here.
  const ys = RESOURCES.map((r) => [r, yieldPer(vs, vs.players.find((p) => p.id === v.me)!, id, r)] as const).filter(([, n]) => n > 0);
  if (ys.length) out.push(`<p class="yields">Per worker: ${ys.map(([r, n]) => `${resIcon(r, resName(r))}${n}`).join(' ')}</p>`);

  if (pv.tribe && pv.tribe.count > 0) {
    const kind = { den: 'Wolf den', camp: 'Tribe camp', gate: 'Crown gate garrison', isle: 'Isle warriors', throne: 'Throne guard' }[pv.tribe.kind];
    const st = tribeStr(vs, id);
    out.push(`<div class="box warnbox">${tribeIcon(pv.tribe.kind, kind)} <b>${kind}</b>: ${pv.tribe.count} warriors (${st}). Clear it with soldiers before you can claim it.</div>`);
  }

  if (mine) {
    const alloc = allocateLabor(vs, v.me);
    const used = alloc.slots.filter((x) => x.province === id).reduce((n, x) => n + x.workers, 0);
    const work = alloc.slots.filter((x) => x.province === id).map((x) => `${x.workers} on ${resName(x.resource).toLowerCase()}`).join(', ');
    out.push(`<p>Work slots: <b>${used} / ${slotsIn(vs, id)}</b>${work ? ` <span class="muted">(${esc(work)})</span>` : ''}</p>`);
  }
  const blds = pv.buildings ?? [];
  if (blds.length) out.push(`<div class="blds">${blds.map((b) => `<span class="bld" title="${esc(BUILDINGS[b].name)}">${buildingIcon(b, BUILDINGS[b].name)} ${esc(BUILDINGS[b].name)}</span>`).join('')}</div>`);
  const cons = v.queues.construction.filter((j) => j.province === id);
  for (const j of cons) out.push(`<div class="job">🏗️ ${esc(BUILDINGS[j.building].name)}: ${plural(j.roundsLeft, 'round')} left ${btn('order', 'Cancel', { o: JSON.stringify({ type: 'cancelBuild', job: j.id }) }, { cls: 'small', title: 'Refunds half the cost' })}</div>`);
  const trn = v.queues.training.filter((j) => j.province === id);
  for (const j of trn) out.push(`<div class="job">${unitIcon(j.unit, UNITS[j.unit].name)} ${j.count} ${esc(UNITS[j.unit].name)}: ${plural(j.roundsLeft, 'round')} left</div>`);

  // Units here.
  const here = v.units.filter((u) => u.at === id);
  if (here.length) out.push(unitsHere(c, id, here));

  if (owner === NEUTRAL && !pv.tribe) {
    out.push(`<div class="box">To claim it, end a move here with your Chief, a scout or a soldier. Claim cost now: ${costHtml(claimCost(vs, v.me), c.stock)}.</div>`);
  }
  if (mine) {
    out.push(buildMenu(c, id));
    out.push(trainMenu(c, id));
  }
  return out.join('');
}

function tribeStr(vs: WarState, id: string) {
  const era = vs.era;
  const t = vs.tribes[id];
  if (!t) return '';
  if (t.kind === 'den') return 'attack 2, defense 2';
  if (t.kind === 'camp') return 'attack 2, defense 3';
  return `attack ${2 + era}, defense ${2 + era}`;
}

function unitsHere(c: PanelCtx, id: string, here: Unit[]): string {
  const { v } = c;
  const groups = new Map<string, Unit[]>();
  for (const u of here) groups.set(u.owner, [...(groups.get(u.owner) ?? []), u]);
  const rows: string[] = [];
  for (const [owner, us] of groups) {
    const counts = new Map<string, number>();
    for (const u of us) counts.set(u.type, (counts.get(u.type) ?? 0) + 1);
    rows.push(`<div class="stack">${chip(v, owner, owner !== v.me)}${owner === v.me ? '<b>Your units</b>' : ''} ${[...counts].map(([t, n]) => `<span class="u">${unitIcon(t as Unit['type'], UNITS[t as Unit['type']].name)}${n > 1 ? `×${n}` : ''} ${esc(UNITS[t as Unit['type']].name)}</span>`).join(' ')}</div>`);
  }
  const mineReady = here.some((u) => u.owner === v.me && u.readyRound <= v.round);
  return `<h3>Units here</h3>${rows.join('')}${mineReady ? btn('armyPick', '🎯 Move these units', { at: id }, { cls: 'primary' }) : ''}`;
}

function buildMenu(c: PanelCtx, id: string): string {
  const { v } = c;
  const idx = mapIndex(v.mapId);
  const def = idx.province.get(id)!;
  const rows: string[] = [];
  const later: string[] = [];
  for (const b of BUILDING_TYPES) {
    const bd = BUILDINGS[b];
    if (b === 'campfire' && v.self.capital) continue;
    const w = bd.where;
    const fits = w === 'any' || (w === 'capital' && def.capital) || (w === 'coastal' && def.coast.length > 0) ||
      (w === 'settlement' && (v.provinces[id]?.buildings ?? []).includes('townHall')) || (Array.isArray(w) && w.includes(def.terrain));
    if (!fits && w !== 'settlement') continue;
    if (bd.age > v.self.age + 1) continue;
    const o: Order = { type: 'build', province: id, building: b };
    const why = c.why(o);
    if (bd.age > v.self.age) {
      later.push(`<span class="later" title="Opens in the ${esc(ageName(bd.age))} age">${BUILDING_EMOJI[b]} ${esc(bd.name)}</span>`);
      continue;
    }
    if (why && /already has|cannot share|cannot be built here|already have/.test(why)) continue;
    rows.push(`<div class="opt${why ? ' off' : ''}"><div>${buildingIcon(b, bd.name)} <b>${esc(bd.name)}</b> <span class="muted">${plural(bd.rounds, 'round')}</span><br><small>${esc(buildingEffect(b))}</small></div><div class="r">${costHtml(bd.cost, c.stock)}<br>${btn('order', 'Build', { o: JSON.stringify(o) }, { disabled: why, cls: 'small' })}</div></div>`);
  }
  const busy = crewsBusy(c.vs, v.me) + c.orders.filter((o) => o.type === 'build').length;
  return `<h3>Build here <span class="muted">(${busy} of ${crews(c.vs, v.me)} crews busy)</span></h3>${rows.join('') || '<p class="muted">Nothing to build here right now.</p>'}${later.length ? `<p class="muted">Next age: ${later.join(' ')}</p>` : ''}`;
}

export function buildingEffect(b: BuildingType): string {
  const bd = BUILDINGS[b];
  const parts: string[] = [];
  if (bd.shelter) parts.push(`shelter ${bd.shelter}`);
  if (bd.hearth) parts.push('hearth (people grow here)');
  if (bd.improvement) parts.push(`+2 slots, +1 ${ECONOMY.resourceNames[bd.improvement].toLowerCase()} per worker`);
  if (bd.slots && !bd.improvement) parts.push(`+${bd.slots} slot`);
  if (bd.storage) parts.push(`storage +${bd.storage}`);
  if (bd.gold) parts.push(`+${bd.gold} gold`);
  if (bd.research) parts.push(`+${bd.research} research`);
  if (bd.defense) parts.push(`+${bd.defense} defense`);
  if (bd.command) parts.push(`+${bd.command} Command`);
  if (bd.opensMarket) parts.push('opens the world market');
  if (bd.trains?.length) parts.push(`trains ${bd.trains.map((t) => UNITS[t].name.toLowerCase()).join(', ')}`);
  return parts.join(', ');
}

function trainMenu(c: PanelCtx, id: string): string {
  const { v, vs } = c;
  const blds = (v.provinces[id]?.buildings ?? []).filter((b) => BUILDINGS[b].trains?.length);
  if (!blds.length) return '';
  const max = batchSize(vs, v.me);
  const rows: string[] = [];
  for (const b of blds) {
    const busy = v.queues.training.some((j) => j.province === id && j.building === b) || c.orders.some((o) => o.type === 'train' && o.province === id && o.building === b);
    for (const t of BUILDINGS[b].trains!) {
      const ud = UNITS[t];
      if (ud.age > v.self.age) continue;
      const n = max;
      const counts = Array.from({ length: n }, (_, i) => i + 1);
      const reason = (k: number) => c.why({ type: 'train', province: id, building: b, unit: t, count: k });
      const opts = counts.map((k) => `<button class="small" data-act="order" data-o="${esc(JSON.stringify({ type: 'train', province: id, building: b, unit: t, count: k }))}"${reason(k) ? ` disabled title="${esc(reason(k)!)}"` : ''}>×${k}</button>`).join('');
      rows.push(`<div class="opt${reason(1) ? ' off' : ''}"><div>${unitIcon(t, ud.name)} <b>${esc(ud.name)}</b> <span class="muted">${ud.noAttack ? 'cannot attack' : `${ud.attack}/${ud.defense}`}, ${plural(trainingRounds(vs, v.me, t), 'round')}</span><br><small>${costHtml(unitCost(vs, v.me, t, 1), c.stock)} each${ud.people ? ', uses 1 survivor' : ''}${ud.claims ? ', claims land' : ''}</small>${busy ? '<br><small class="muted">This building is busy this round.</small>' : ''}</div><div class="r">${opts}</div></div>`);
    }
  }
  return `<h3>Train <span class="muted">(Command ${commandUsed(vs, v.me)} of ${command(vs, v.me)})</span></h3>${rows.join('')}`;
}

function seaPanel(c: PanelCtx, id: string): string {
  const { v } = c;
  const z = mapIndex(v.mapId).sea.get(id)!;
  const here = v.units.filter((u) => u.at === id);
  return `<h2>${esc(z.name)}</h2><p class="muted">Sea zone${v.visibleSeas.includes(id) ? '' : ' (not in sight)'}. Touches ${z.coast.map((p) => esc(placeName(v.mapId, p))).join(', ')}.</p>${here.length ? unitsHere(c, id, here) : '<p class="muted">No ships seen here.</p>'}`;
}

// ---------- army ----------

export function armyPanel(c: PanelCtx, odds: Map<string, number>): string {
  const { v } = c;
  const mine = v.units.filter((u) => u.owner === v.me);
  const byPlace = new Map<string, Unit[]>();
  for (const u of mine) byPlace.set(u.at, [...(byPlace.get(u.at) ?? []), u]);
  const out: string[] = [];
  out.push(`<h2>Army</h2><p class="muted">Command ${commandUsed(c.vs, v.me)} of ${command(c.vs, v.me)}. Pick a stack, tick the units, then click a highlighted place on the map. Red means a battle.</p>`);
  if (v.round < (WAR.protection.noWarBefore ?? 20)) out.push(`<div class="box">Peace time: no attacks on other players before round ${WAR.protection.noWarBefore}. Wolves and tribes can be fought now.</div>`);
  if (c.army) {
    const units = mine.filter((u) => u.at === c.army!.at);
    out.push(`<div class="box sel"><b>Selected at ${esc(placeName(v.mapId, c.army.at))}</b><div class="picks">${units
      .map((u) => {
        const ready = u.readyRound <= v.round;
        const queued = c.orders.some((o) => o.type === 'move' && o.units.includes(u.id));
        return `<label class="${ready ? '' : 'off'}"><input type="checkbox" data-act="armyToggle" data-u="${u.id}"${c.army!.ids.includes(u.id) ? ' checked' : ''}${ready ? '' : ' disabled'}> ${unitIcon(u.type, UNITS[u.type].name)} ${esc(UNITS[u.type].name)} <small class="muted">${unitStrength(c.vs, u, 'attack', u.at)}/${unitStrength(c.vs, u, 'defense', u.at)}${ready ? '' : ', new, moves next round'}${queued ? ', has orders' : ''}</small></label>`;
      })
      .join('')}</div>`);
    if (odds.size) {
      out.push(`<p><b>Attack odds</b> (200 simulated battles): ${[...odds].map(([to, p]) => `${esc(placeName(v.mapId, to))} <b class="${p >= 0.6 ? 'good' : p < 0.4 ? 'neg' : ''}">${Math.round(p * 100)}%</b>`).join(', ')}</p>`);
    }
    out.push(`${btn('armyClear', 'Done')}</div>`);
  }
  if (!byPlace.size) out.push('<p>You have no units. Train scouts and soldiers in the province panel.</p>');
  for (const [at, us] of byPlace) {
    const counts = new Map<string, number>();
    for (const u of us) counts.set(u.type, (counts.get(u.type) ?? 0) + 1);
    const ready = us.filter((u) => u.readyRound <= v.round).length;
    out.push(`<div class="stack row"><div><b>${esc(placeName(v.mapId, at))}</b><br>${[...counts].map(([t, n]) => `<span class="u">${unitIcon(t as Unit['type'], t)}${n > 1 ? `×${n}` : ''}</span>`).join(' ')}</div>${btn('armyPick', 'Select', { at }, { disabled: ready ? null : 'These units are new and move next round', cls: 'small' })}</div>`);
  }
  const moves = c.orders.map((o, i) => [o, i] as const).filter(([o]) => o.type === 'move');
  if (moves.length) out.push(`<h3>Queued moves</h3>${moves.map(([o, i]) => `<div class="job">${esc(describeOrder(v, o))} ${btn('unorder', '✕', { i }, { cls: 'small', title: 'Cancel this move' })}</div>`).join('')}`);
  return out.join('');
}

export function computeOdds(c: PanelCtx, targets: Map<string, 'move' | 'attack'>): Map<string, number> {
  const out = new Map<string, number>();
  if (!c.army?.ids.length) return out;
  for (const [to, kind] of targets) {
    if (kind !== 'attack') continue;
    try {
      out.set(to, battleOdds(c.vs, c.v.me, c.army.ids, to, 200));
    } catch {
      /* war layer not ready */
    }
  }
  return out;
}

// ---------- labor ----------

export function laborPanel(c: PanelCtx): string {
  const { v, vs } = c;
  const plan = (c.orders.find((o) => o.type === 'setLabor') as Extract<Order, { type: 'setLabor' }> | undefined)?.labor ?? v.self.labor;
  const alloc = allocateLabor(vs, v.me, plan);
  const pop = v.self.population;
  const assigned = RESOURCES.reduce((n, r) => n + (plan[r] ?? 0), 0);
  const res = unlockedResources(v.self.age);
  const rows = res.map((r) => {
    const n = plan[r] ?? 0;
    const placed = alloc.placed[r];
    const noSlot = alloc.noSlot[r];
    return `<tr><td>${resIcon(r, resName(r))} ${esc(resName(r))}</td><td class="num">${btn('labor', '−', { r, d: -1 }, { cls: 'small', disabled: n <= 0 ? 'No workers here' : null })} <b>${n}</b> ${btn('labor', '+', { r, d: 1 }, { cls: 'small', disabled: assigned >= pop ? 'Every survivor already has a job' : null })}</td><td>${placed ? `<span class="good">${signed(alloc.output[r])}</span>` : ''}${noSlot ? ` <span class="neg" title="No free work slot for these workers">${noSlot} without a slot</span>` : ''}</td></tr>`;
  });
  const presets = Object.keys(ECONOMY.laborPresets).map((k) => btn('laborPreset', { balanced: 'Balanced', food: 'Food first', build: 'Build', war: 'War economy' }[k] ?? k, { k }, { cls: 'small' })).join(' ');
  const growthOn = (c.orders.find((o) => o.type === 'setGrowth') as { on: boolean } | undefined)?.on ?? v.self.growth;
  const spare = pop - assigned;
  return `<h2>Workers</h2>
    <p>You have <b>${plural(pop, 'survivor')}</b> who can work. Each one works one slot in a province you own; the game picks the best slots.</p>
    <table class="labor">${rows.join('')}</table>
    ${spare > 0 ? `<p class="muted">${plural(spare, 'spare worker')} will help where it pays most.</p>` : ''}
    ${alloc.idle > 0 ? `<p class="neg">${plural(alloc.idle, 'worker')} idle: claim more land or build farms, lumber camps and quarries for more slots.</p>` : ''}
    <p>Presets: ${presets}</p>
    <p><label><input type="checkbox" data-act="growth"${growthOn ? ' checked' : ''}> Let the population grow (costs ${ECONOMY.growth.cost ?? 5} food per new person)</label></p>
    <p class="muted">Output shown before season effects. ${v.season === 3 ? 'Winter halves food.' : v.season === 2 ? 'Autumn harvest: food +25 percent.' : ''}</p>`;
}

// ---------- age and research ----------

export function agePanel(c: PanelCtx): string {
  const { v, vs } = c;
  const age = v.self.age;
  const next = AGES[age];
  const out: string[] = [];
  out.push(`<h2>${esc(ageTitle(age))}</h2>`);
  const edge = REALM_EDGES[v.self.realm];
  if (edge) {
    const land = realmLook(v.self.realm, 0).landscape;
    out.push(`<div class="box edge-box"><b>Your realm's edge: ${esc(`${edge.icon ?? '★'} ${edge.name}`)}</b><br>${esc(edge.text)}${land ? `<br><small class="muted">Your land: ${esc(land)}. Every homeland has different land and a different edge; the totals are balanced.</small>` : ''}</div>`);
  }
  const job = v.queues.landmark[0];
  if (job) {
    const lm = AGES[job.age - 1]?.landmarks?.[job.choice];
    out.push(`<div class="box sel">🏗️ Building the <b>${esc(lm?.name ?? job.landmark)}</b>: ${plural(job.roundsLeft, 'round')} left. When it is done you enter the ${esc(ageName(job.age))} age.</div>`);
  } else if (next) {
    const needs = next.needs ?? {};
    const people = peopleCount(vs, vs.players.find((p) => p.id === v.me)!);
    const provs = Object.values(v.provinces).filter((p) => p.owner === v.me).length;
    const have = ownedBuildings(vs, v.me);
    const checks: [boolean, string][] = [];
    if (needs.population) checks.push([people >= needs.population, `${needs.population} people (you have ${people})`]);
    if (needs.provinces) checks.push([provs >= needs.provinces, `${needs.provinces} provinces (you have ${provs})`]);
    for (const b of needs.buildings ?? []) checks.push([have.includes(b), `a ${BUILDINGS[b].name.toLowerCase()}`]);
    for (const [r, n] of Object.entries(needs.stock ?? {})) checks.push([(v.self.stock[r as Resource] ?? 0) >= (n as number), `${n} ${resName(r as Resource).toLowerCase()} in stock`]);
    const cost = ageCost(vs, v.me);
    const behind = age < v.era;
    out.push(`<h3>Next: ${esc(ageTitle(age + 1))}</h3><ul class="checks">${checks.map(([ok, t]) => `<li class="${ok ? 'ok' : 'no'}">${ok ? '✔' : '✗'} ${esc(t)}</li>`).join('')}</ul>`);
    out.push(`<p>Cost: ${costHtml(cost, c.stock)} · builds in ${plural(landmarkRounds(vs, v.me), 'round')}${behind ? ' <span class="good">(behind the world era: 25 percent off, 1 round faster)</span>' : ''}</p>`);
    out.push('<p>Pick your landmark. It is built in your capital and everyone sees it.</p><div class="cards">');
    for (const k of ['A', 'B'] as const) {
      const lm = next.landmarks?.[k];
      if (!lm) continue;
      const o: Order = { type: 'startAge', landmark: k };
      const queued = c.orders.some((x) => x.type === 'startAge' && x.landmark === k);
      const why = queued ? null : c.why(o);
      out.push(`<div class="card${queued ? ' chosen' : ''}">${landmarkIcon(lm.id, lm.name, 'lm')}<b>${esc(lm.name)}</b><p>${esc(lm.text)}</p>${queued ? '<p class="good">Chosen for this round</p>' : btn('order', 'Build this landmark', { o: JSON.stringify(o) }, { disabled: why, cls: 'primary small' })}</div>`);
    }
    out.push('</div>');
  } else out.push('<p>You reached the last age.</p>');
  const built = v.self.landmarks;
  if (built.length) out.push(`<p>Your landmarks: ${built.map((id) => esc(landmarkName(id))).join(', ')}</p>`);
  // World era clock.
  const eraRounds = ECONOMY.eraClock.rounds;
  const nextEra = eraRounds[v.era - 1];
  out.push(`<p class="muted">World era: ${esc(AGES[v.era - 1]?.era ?? '')}${nextEra ? `, next era at round ${Math.round(nextEra * (vs.roundLimit / 90))}` : ''}. Players behind the world era age up cheaper.</p>`);

  // Research.
  out.push(`<h2>Research <span class="muted">${v.self.research} points</span></h2><table class="tech">`);
  for (const t of TECH_TRACKS) {
    const tr = (ECONOMY.research.tracks as Record<TechTrack, { name: string; minAge: number }>)[t];
    const lvl = v.self.tech[t];
    const cost = researchCost(vs, v.me, t);
    const o: Order = { type: 'research', track: t };
    const queued = c.orders.some((x) => x.type === 'research' && x.track === t);
    out.push(`<tr><td><b>${esc(tr.name)}</b><br><small class="muted">${esc(techText(t))}</small></td><td>${'●'.repeat(lvl)}${'○'.repeat(3 - lvl)}</td><td>${lockedText(v.self.age, tr.minAge) ?? (cost === null ? 'done' : queued ? '<span class="good">queued</span>' : btn('order', `${cost} pts`, { o: JSON.stringify(o) }, { disabled: c.why(o), cls: 'small' }))}</td></tr>`);
  }
  out.push('</table>');
  return out.join('');
}

function lockedText(age: number, minAge: number): string | null {
  return age < minAge ? `<small class="muted">opens in ${esc(ageName(minAge))}</small>` : null;
}

function techText(t: TechTrack) {
  return { tools: '+1 output per worker (all but gold)', land: '+1 attack for land units per level', naval: '+1 attack and defense at sea', air: '+1 air range and attack' }[t];
}

function landmarkName(id: string) {
  for (const a of AGES) for (const k of ['A', 'B'] as const) if (a.landmarks?.[k]?.id === id) return a.landmarks[k].name;
  return id;
}

// ---------- diplomacy ----------

export function diplomacyPanel(c: PanelCtx): string {
  const { v } = c;
  const out: string[] = [];
  const protectedUntil = WAR.protection.noWarBefore;
  out.push('<h2>Diplomacy</h2>');
  if (v.round < protectedUntil) out.push(`<div class="box">Protection: no wars, deals or gifts before round ${protectedUntil} (${plural(protectedUntil - v.round, 'round')} left). Capitals are safe until round ${WAR.protection.capitalSafeBefore}.</div>`);
  const offers = v.diplomacy.offers.filter((o) => o.to === v.me);
  if (offers.length) {
    out.push('<h3>Offers to you</h3>');
    for (const o of offers) {
      const ans = c.orders.find((x) => x.type === 'answer' && x.offer === o.id) as { accept: boolean } | undefined;
      const what = o.kind === 'deal' ? `a deal: they give ${costHtml(o.give ?? {})}, you give ${costHtml(o.get ?? {})}${o.pact ? ' (with a pact)' : ''}` : o.kind === 'pact' ? `a non-aggression pact (${WAR.diplomacy.pactRounds} rounds)` : o.kind === 'alliance' ? 'an alliance' : 'peace';
      out.push(`<div class="box">${chip(v, o.from)} offers ${what}. ${ans ? `<b>${ans.accept ? 'Accepting' : 'Declining'}</b>` : `${btn('order', 'Accept', { o: JSON.stringify({ type: 'answer', offer: o.id, accept: true }) }, { cls: 'small primary', disabled: c.why({ type: 'answer', offer: o.id, accept: true }) })} ${btn('order', 'Decline', { o: JSON.stringify({ type: 'answer', offer: o.id, accept: false }) }, { cls: 'small' })}`}</div>`);
    }
  }
  const al = v.diplomacy.alliances.find((a) => a.members.includes(v.me));
  if (al) out.push(`<p>Your alliance: ${al.members.map((m) => chip(v, m)).join(' ')} since round ${al.since}. ${btn('order', 'Leave alliance', { o: JSON.stringify({ type: 'leaveAlliance' }) }, { cls: 'small' })}</p>`);
  out.push('<table class="dip"><tr><th>Realm</th><th>Age</th><th>Land</th><th>Score</th><th>Status</th></tr>');
  const key = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const early = v.round < protectedUntil;
  for (const p of [...v.players].sort((a, b) => b.score - a.score)) {
    const me = p.id === v.me;
    const stance = v.diplomacy.stances[key(p.id, v.me)] ?? 'peace';
    const pact = v.diplomacy.pacts.find((x) => (x.a === p.id && x.b === v.me) || (x.b === p.id && x.a === v.me));
    const allied = al?.members.includes(p.id);
    const pending = v.diplomacy.pendingWars.find((w) => (w.from === p.id && w.to === v.me) || (w.to === p.id && w.from === v.me));
    let status = me ? '<i>you</i>' : allied ? '<span class="good">Allied</span>' : stance === 'war' ? '<span class="neg">At war</span>' : pact ? `Pact to R${pact.until}` : 'Peace';
    if (pending && !me) status += ' <span class="neg">war next round</span>';
    const marks = `${p.leader ? ' <span class="mark leader" title="Leader: top score with 20 percent of the land. Enemies get +1 attack against them.">★ Leader</span>' : ''}${p.traitor ? ' <span class="mark traitor" title="Broke a pact or attacked an ally">⚠ Traitor</span>' : ''}${p.rebel ? ' <span class="mark">Rebel</span>' : ''}`;
    const kind = p.kind === 'bot' ? ` <small class="muted">bot, ${p.difficulty}</small>` : p.botControlled ? ' <small class="muted">away (bot)</small>' : '';
    out.push(`<tr class="${me ? 'me' : ''}"><td>${chip(v, p.id)} ${edgeBadge(p.realm, false)}${marks}${kind}</td><td>${esc(ageName(p.age))}</td><td>${p.provinces}</td><td>${p.score}</td><td>${status}</td></tr>`);
    if (me || early) continue;
    const a: string[] = [];
    const war: Order = { type: 'declareWar', target: p.id };
    const peace: Order = { type: 'offerPeace', target: p.id };
    const pactO: Order = { type: 'offerPact', target: p.id };
    const allyO: Order = { type: 'offerAlliance', target: p.id };
    if (stance === 'war') a.push(btn('order', '🕊 Offer peace', { o: JSON.stringify(peace) }, { cls: 'small', disabled: c.why(peace) }));
    else if (!allied) {
      if (!pact) a.push(btn('order', '📜 Pact', { o: JSON.stringify(pactO) }, { cls: 'small', disabled: c.why(pactO) }));
      a.push(btn('order', '🤝 Alliance', { o: JSON.stringify(allyO) }, { cls: 'small', disabled: c.why(allyO) }));
      a.push(btn('confirmWar', '⚔️ War', { t: p.id }, { cls: 'small danger', disabled: c.why(war) }));
    }
    a.push(btn('dealWith', '🪙 Deal', { t: p.id }, { cls: 'small' }));
    out.push(`<tr class="acts-row"><td colspan="5"><div class="acts">${a.join(' ')}</div></td></tr>`);
  }
  out.push('</table>');
  const d = c.dealDraft;
  if (d.target) {
    const res = RESOURCES;
    const sel = (name: string, cur: Resource) => `<select data-deal="${name}">${res.map((r) => `<option value="${r}"${r === cur ? ' selected' : ''}>${esc(resName(r))}</option>`).join('')}</select>`;
    const o: Order = { type: 'offerDeal', target: d.target, give: { [d.giveRes]: d.giveQty }, get: { [d.getRes]: d.getQty }, pact: d.pact };
    out.push(`<div class="box sel"><b>Deal with ${esc(playerName(v, d.target))}</b><p>You give <input type="number" min="0" data-deal="giveQty" value="${d.giveQty}"> ${sel('giveRes', d.giveRes)}</p><p>You get <input type="number" min="0" data-deal="getQty" value="${d.getQty}"> ${sel('getRes', d.getRes)}</p><p><label><input type="checkbox" data-deal="pact"${d.pact ? ' checked' : ''}> Attach a non-aggression pact</label></p>${btn('order', 'Send offer', { o: JSON.stringify(o) }, { cls: 'primary small', disabled: c.why(o) })} ${btn('dealClose', 'Close', {}, { cls: 'small' })}<p class="muted">Bots accept deals worth at least 10 percent more to them at market prices.</p></div>`);
  }
  out.push(`<p class="muted">War takes effect one round after you declare it. Breaking a pact or attacking an ally marks you a Traitor (−1 defense for ${WAR.diplomacy.traitorRounds} rounds, no pacts for ${WAR.diplomacy.noPactRounds}). Alliances hold up to ${WAR.diplomacy.allianceCap} realms and share Throne and Domination wins.</p>`);
  return out.join('');
}

// ---------- market ----------

export function marketPanel(c: PanelCtx, qty: number): string {
  const { v, vs } = c;
  const closed = marketCheck(vs, v.me);
  const out: string[] = ['<h2>World market</h2>'];
  if (closed) out.push(`<div class="box">${esc(closed)} Build a market in a town hall province to trade.</div>`);
  out.push(`<p>Amount: ${[5, 10, 25, 50].map((n) => `<button class="small${n === qty ? ' on' : ''}" data-act="mqty" data-n="${n}">${n}</button>`).join(' ')}</p>`);
  out.push('<table class="market"><tr><th>Good</th><th>Price</th><th>You have</th><th></th></tr>');
  for (const g of GOODS) {
    const buy: Order = { type: 'buy', good: g, qty };
    const sell: Order = { type: 'sell', good: g, qty };
    const pb = quote(vs, g, qty, true, v.me);
    const ps = quote(vs, g, qty, false, v.me);
    out.push(`<tr><td>${resIcon(g, resName(g))} ${esc(resName(g))}</td><td>${v.prices[g].toFixed(1)}</td><td>${Math.floor(c.stock[g])}</td><td>${btn('order', `Buy ${qty} (${pb}🪙)`, { o: JSON.stringify(buy) }, { cls: 'small', disabled: closed ?? c.why(buy) })} ${btn('order', `Sell ${qty} (+${ps}🪙)`, { o: JSON.stringify(sell) }, { cls: 'small', disabled: closed ?? c.why(sell) })}</td></tr>`);
  }
  out.push('</table><p class="muted">Each trade moves the price 2 percent. Prices drift back over time. Trades happen at resolution in initiative order.</p>');
  return out.join('');
}

// ---------- orders ----------

export function ordersPanel(c: PanelCtx): string {
  const { v } = c;
  if (!c.orders.length) return '<h2>Orders this round</h2><p class="muted">No orders yet. Your workers keep their jobs, and buildings and training continue on their own. You can press Ready at any time.</p>';
  return `<h2>Orders this round</h2><ol class="orders">${c.orders.map((o, i) => `<li>${esc(describeOrder(v, o))} ${btn('unorder', '✕', { i }, { cls: 'small', title: 'Remove this order' })}</li>`).join('')}</ol><p class="muted">Costs are reserved now and paid when the round resolves.</p>`;
}
