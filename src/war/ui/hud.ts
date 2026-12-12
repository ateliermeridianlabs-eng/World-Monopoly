// Top bar: resources with income and cap, people and shelter, Command, crews, season, round, timer, era,
// initiative order, victory progress. Plus the round report, pass screen and game-over overlays.
import { AGES, RESOURCE_NAMES, WAR } from '../data';
import { command, commandUsed, crews, crewsBusy, productionPreview, roundsToWinter, shelter, shelterUsed, storageCap } from '../engine';
import type { NewsItem, PlayerView, Report, Resource, Stock, WarState } from '../types';
import { RES_EMOJI, resIcon, seasonIcon } from './art';
import { esc, plural, signed } from './dom';
import { ageName, chip, costHtml, lookOf, placeName, resName, unlockedResources } from './helpers';
import { SEASONS } from './map';

export function hudHtml(v: PlayerView, vs: WarState, stock: Stock, timerLeft: number | null): string {
  const me = v.me;
  const prev = productionPreview(vs, me);
  const look = lookOf(v, me);
  const res = unlockedResources(v.self.age);
  const items = res.map((r) => {
    const cap = storageCap(vs, me, r);
    const net = Math.round(prev.net[r]);
    const have = Math.floor(stock[r]);
    const after = v.self.stock[r] + prev.net[r];
    const starving = r === 'food' && after < 0;
    const wasting = cap !== Infinity && after > cap;
    const cls = starving || (net < 0 && after < 0) ? 'bad' : wasting ? 'waste' : '';
    const title = `${RESOURCE_NAMES[r]}: ${have} after this round's orders${cap !== Infinity ? `, storage cap ${cap}` : ''}. Next round: ${signed(net)} (made ${Math.round(prev.produced[r])}, used ${Math.round(prev.consumed[r])})${starving ? '. Not enough food: people will starve!' : ''}${wasting ? '. Over the cap: the extra is wasted.' : ''}`;
    return `<div class="res ${cls}" title="${esc(title)}" data-res="${r}">${resIcon(r, resName(r))}<b>${have}</b>${cap !== Infinity ? `<small class="cap">/${cap}</small>` : ''}<small class="inc ${net < 0 ? 'neg' : net > 0 ? 'pos' : ''}">${signed(net)}</small></div>`;
  });
  const people = shelterUsed(vs, me);
  const shel = shelter(vs, me);
  const cmdU = commandUsed(vs, me);
  const cmd = command(vs, me);
  const cr = crews(vs, me);
  const crB = crewsBusy(vs, me) + v.orders.filter((o) => o.type === 'build').length;
  const toWinter = roundsToWinter(v.round);
  const seasonText = v.season === 3 ? 'Winter now: food -50 percent, firewood needed' : toWinter === 0 ? '' : `Winter in ${plural(toWinter, 'round')}`;
  const timer = timerLeft !== null ? `<div class="timer${timerLeft <= 10 ? ' low' : ''}" title="Time left to plan">⏱ ${timerLeft}s</div>` : '';
  const init = v.initiative.map((id, i) => `<span class="ini${id === me ? ' me' : ''}" style="--c:${lookOf(v, id).color}" title="${i + 1}. ${esc(v.players.find((p) => p.id === id)?.name ?? '')}">${esc(lookOf(v, id).emblem)}</span>`).join('');
  const vic = victoryBars(v);
  return `<div class="hud-l"><span class="realm" style="--c:${look.color}"><b>${esc(look.emblem)}</b>${esc(v.self.name)}</span><span class="age" title="Your age">${esc(ageName(v.self.age))}</span><button class="small rules-btn" data-act="rules" title="How to play: goals, rules and numbers">📖 Rules</button></div>
  <div class="hud-res">${items.join('')}
    <div class="res${people >= shel ? ' waste' : ''}" title="People (survivors and soldiers) / shelter. Growth stops at the shelter cap.">${resIcon('people', 'People')}<b>${people}</b><small class="cap">/${shel}</small></div>
    <div class="res${cmdU > cmd ? ' bad' : ''}" title="Command: army size used / cap">${RES_EMOJI.command}<b>${cmdU}</b><small class="cap">/${cmd}</small></div>
    <div class="res" title="Construction crews busy / total">${RES_EMOJI.crews}<b>${crB}</b><small class="cap">/${cr}</small></div>
    <div class="res" title="Research points (spend them in the Age tab)">${resIcon('research', 'Research')}<b>${v.self.research}</b><small class="inc pos">+${prev.research}</small></div>
  </div>
  <div class="hud-r"><div class="round" title="Round ${v.round} of ${v.roundLimit}">Round <b>${v.round}</b>/${v.roundLimit}</div><div class="season s${v.season}" title="${esc(seasonText)}"><span>${seasonIcon(v.season, SEASONS[v.season])} ${SEASONS[v.season]}</span>${seasonText && v.season !== 3 ? `<small>${esc(seasonText)}</small>` : v.season === 3 ? '<small>food -50%</small>' : ''}</div><div class="era" title="World era: players behind it age up 25 percent cheaper">🌍 ${esc(AGES[v.era - 1]?.era ?? '')} era</div>${timer}<div class="initiative" title="Initiative this round: moves resolve in this order">${init}</div>${vic}</div>`;
}

function victoryBars(v: PlayerView): string {
  const T = WAR.victory;
  const throne = v.victory.throne;
  const dom = v.victory.domination;
  const names = (ids: string[]) => ids.map((id) => v.players.find((p) => p.id === id)?.name ?? id).join(' + ');
  const bar = (label: string, streak: number, need: number, holders: string[], tip: string) =>
    `<div class="vbar" title="${esc(tip)}"><span>${label}</span><i style="--p:${Math.min(1, streak / need)}"></i><small>${holders.length ? `${esc(names(holders))} ${streak}/${need}` : 'nobody'}</small></div>`;
  return `<div class="victory">${bar('👑 Throne', throne.streak, T.throne.rounds, throne.holders, `Hold the Throne and ${T.throne.gates} Crown gates for ${T.throne.rounds} rounds in a row`)}${bar('🗺 Domination', dom.streak, T.domination.rounds, dom.holders, `Hold ${Math.round(T.domination.share * 100)} percent of all land (${Math.round(T.domination.allianceShare * 100)} percent as an alliance) for ${T.domination.rounds} rounds`)}</div>`;
}

export function reportHtml(v: PlayerView, report: Report): string {
  const mapId = v.mapId;
  const line = (label: string, c: Partial<Record<Resource, number>>) => {
    const parts = Object.entries(c).filter(([, n]) => (n as number) > 0);
    return parts.length ? `<p><b>${label}</b> ${costHtml(Object.fromEntries(parts.map(([r, n]) => [r, Math.round(n as number)])))}</p>` : '';
  };
  const events = report.events.filter((e) => e.kind !== 'season');
  const icon: Record<string, string> = {
    built: '🏗️', trained: '🎖️', researched: '🔬', age: '🏛️', landmark: '🗿', claimed: '🚩', claimFailed: '⚠️', starved: '💀', grew: '👶', wasted: '🗑️',
    battle: '⚔️', captured: '🏴', lost: '💔', cleared: '🐺', disbanded: '🪦', unpaid: '💸', chief: '👑', deal: '🤝', diplomacy: '📜', market: '🪙', rebel: '🔥', invalid: '⚠️', info: 'ℹ️',
  };
  const battles = report.battles.map((b) => {
    const att = b.attacker === v.me ? 'You' : b.attacker === 'neutral' ? 'Tribe' : esc(v.players.find((p) => p.id === b.attacker)?.name ?? b.attacker);
    const def = b.defender === v.me ? 'you' : b.defender === 'neutral' ? 'the tribe' : esc(v.players.find((p) => p.id === b.defender)?.name ?? b.defender);
    return `<li>⚔️ ${att} attacked ${def} at <b>${esc(placeName(mapId, b.at))}</b>: ${b.attackerWon ? 'attackers won' : 'defenders held'}${b.captured ? ', province captured' : ''}. Attackers lost ${b.attackerLost.length}, defenders lost ${b.defenderLost.length + (b.tribeLost ?? 0)}.</li>`;
  });
  const news = v.news.filter((n) => n.round === report.round);
  return `<h2>Round ${report.round} report</h2>
    ${report.starved ? `<p class="neg big">💀 ${plural(report.starved, 'person', 'people')} starved. Put more workers on food or build farms.</p>` : ''}
    ${report.grown ? `<p class="good">👶 ${plural(report.grown, 'new person', 'new people')} joined your realm.</p>` : ''}
    ${line('Made:', report.produced)}${line('Used:', report.consumed)}${line('Wasted (over the cap):', report.wasted)}
    ${battles.length ? `<h3>Battles</h3><ul>${battles.join('')}</ul>` : ''}
    ${events.length ? `<h3>What happened</h3><ul class="events">${events.map((e) => `<li>${icon[e.kind] ?? '•'} ${esc(e.text)}</li>`).join('')}</ul>` : '<p class="muted">A quiet round.</p>'}
    ${news.length ? `<h3>World news</h3><ul class="events">${news.map((n) => `<li>${newsIcon(n)} ${esc(n.text)}</li>`).join('')}</ul>` : ''}`;
}

export function newsIcon(n: NewsItem): string {
  return ({ age: '🏛️', landmark: '🗿', war: '⚔️', peace: '🕊️', pact: '📜', alliance: '🤝', betrayal: '🗡️', capital: '🏴', crown: '👑', throne: '👑', rebel: '🔥', victory: '🏆', era: '🌍', season: '🍂', info: 'ℹ️' } as Record<string, string>)[n.kind] ?? '•';
}

export function tickerHtml(v: PlayerView): string {
  const items = [...v.news].slice(-8).reverse();
  if (!items.length) return '<span class="muted">World news appears here.</span>';
  return items.map((n) => `<span class="news">R${n.round} ${newsIcon(n)} ${esc(n.text)}</span>`).join('');
}

export function landmarkNewsHtml(v: PlayerView): string {
  const others = v.landmarksInProgress.filter((j) => j.player !== v.me);
  if (!others.length) return '';
  return others.map((j) => {
    const lm = AGES[j.age - 1]?.landmarks?.[j.choice];
    return `<span class="news">${chip(v, j.player, true)} is building the ${esc(lm?.name ?? j.landmark)} (${plural(j.roundsLeft, 'round')} left)</span>`;
  }).join('');
}

export function overHtml(v: PlayerView): string {
  const w = v.winner!;
  const why = { throne: 'held the Throne and the Crown gates', domination: 'dominated the land', reckoning: 'had the highest score at the Reckoning' }[w.reason];
  const names = w.players.map((id) => chip(v, id)).join(' ');
  const youWon = w.players.includes(v.me);
  const ranked = [...v.players].sort((a, b) => b.score - a.score);
  return `<div class="over-card"><h1>${youWon ? '🏆 Victory!' : 'The age has ended'}</h1><p class="big">${names} ${esc(why)} in round ${w.round}.</p>
    <table class="dip"><tr><th>#</th><th>Realm</th><th>Age</th><th>Land</th><th>Score</th></tr>${ranked.map((p, i) => `<tr><td>${i + 1}</td><td>${chip(v, p.id)}</td><td>${esc(ageName(p.age))}</td><td>${p.provinces}</td><td>${p.score}</td></tr>`).join('')}</table>
    <p><button class="primary" data-act="newGame">New game</button></p></div>`;
}

export const passHtml = (name: string, color: string, emblem: string, round: number) => `<div class="pass-card" style="--c:${color}">
  <div class="emblem">${esc(emblem)}</div><h1>Pass the device to ${esc(name)}</h1>
  <p>Round ${round}. Everyone else, look away: orders are secret until the round resolves.</p>
  <button class="primary big" data-act="takeSeat">I am ${esc(name)}: start my turn</button></div>`;

