// War layer: victory (spec 14) and the Leader mark (spec 9).
//   Throne: hold the Throne plus at least 4 Crown gates (alone, or as an alliance at least 5 rounds old) at the end
//   of 3 rounds in a row (2 in the Reckoning). Domination: 30 percent of all land provinces alone or 45 percent as
//   an alliance, 3 rounds in a row. The Reckoning: highest score at the last round. The game always ends then.
import { WAR, mapIndex } from '../data';
import { NEUTRAL } from '../types';
import type { VictoryState, WarState, Winner } from '../types';
import type { RoundContext } from './context';
import { winGroup } from './diplomacy';
import { paceRound, playerById } from './state';

const V = WAR.victory;

const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

function bump(track: VictoryState['throne'], holders: string[]) {
  const h = [...holders].sort();
  if (!h.length) {
    track.holders = [];
    track.streak = 0;
  } else if (same(h, track.holders)) track.streak++;
  else {
    track.holders = h;
    track.streak = 1;
  }
}

export const inReckoning = (s: WarState) => s.round >= paceRound(s, WAR.reckoning.fromRound);

/** Rounds in a row needed for a Throne win right now. */
export const throneRoundsNeeded = (s: WarState) => (inReckoning(s) ? V.throne.reckoningRounds : V.throne.rounds);

/** Crown gates needed with the Throne (never more than the map has). */
export function gatesNeeded(s: WarState): number {
  const gates = mapIndex(s.mapId).map.provinces.filter((p) => p.region === 'gate').length;
  return Math.min(V.throne.gates, gates);
}

/** Who currently meets the Throne condition (sorted ids), or []. */
export function throneHolders(s: WarState): string[] {
  const idx = mapIndex(s.mapId);
  const throne = idx.map.provinces.find((p) => p.region === 'throne');
  if (!throne) return [];
  const owner = s.provinces[throne.id].owner;
  if (owner === NEUTRAL) return [];
  const group = winGroup(s, owner);
  const gates = idx.map.provinces.filter((p) => p.region === 'gate' && group.includes(s.provinces[p.id].owner)).length;
  return gates >= gatesNeeded(s) ? group : [];
}

export function dominationNeeded(s: WarState, alliance: boolean): number {
  const total = mapIndex(s.mapId).landIds.length;
  return Math.ceil((alliance ? V.domination.allianceShare : V.domination.share) * total);
}

/** Who currently meets the Domination condition (sorted ids), or []. */
export function dominationHolders(s: WarState): string[] {
  const count = new Map<string, number>();
  for (const ps of Object.values(s.provinces)) if (ps.owner !== NEUTRAL) count.set(ps.owner, (count.get(ps.owner) ?? 0) + 1);
  let best: { ids: string[]; n: number } | null = null;
  for (const p of s.players) {
    const group = winGroup(s, p.id);
    const n = group.reduce((a, id) => a + (count.get(id) ?? 0), 0);
    const need = group.length > 1 ? dominationNeeded(s, true) : dominationNeeded(s, false);
    const solo = count.get(p.id) ?? 0;
    if (solo >= dominationNeeded(s, false) && (!best || solo > best.n)) best = { ids: [p.id], n: solo };
    if (group.length > 1 && n >= need && (!best || n > best.n)) best = { ids: group, n };
  }
  return best ? [...best.ids].sort() : [];
}

/** Leader (anti-runaway): the top-scoring player who also holds at least minLandShare of land provinces. */
export function computeLeader(s: WarState): string | null {
  const total = mapIndex(s.mapId).landIds.length;
  const top = [...s.players].sort((a, b) => b.score - a.score || a.seat - b.seat)[0];
  if (!top) return null;
  const owned = Object.values(s.provinces).filter((p) => p.owner === top.id).length;
  return owned >= WAR.leader.minLandShare * total ? top.id : null;
}

function win(s: WarState, ctx: RoundContext, winner: Winner, text: string) {
  s.winner = winner;
  ctx.news({ kind: 'victory', text, players: winner.players });
}

const names = (s: WarState, ids: string[]) => ids.map((id) => playerById(s, id).name).join(' and ');

/** Checks step: Leader mark, streaks, winner. */
export function checkVictory(s: WarState, ctx: RoundContext): void {
  if (s.winner) return;
  const leader = computeLeader(s);
  if (leader !== s.diplomacy.leader) {
    s.diplomacy.leader = leader;
    if (leader) ctx.news({ kind: 'info', text: `${playerById(s, leader).name} is the Leader: everyone at war with them gets +${WAR.leader.attackBonus} attack against them.`, players: [leader] });
  }
  bump(s.victory.throne, throneHolders(s));
  bump(s.victory.domination, dominationHolders(s));
  const t = s.victory.throne;
  if (t.holders.length && t.streak >= throneRoundsNeeded(s)) {
    win(s, ctx, { players: [...t.holders], reason: 'throne', round: s.round }, `${names(s, t.holders)} ${t.holders.length > 1 ? 'hold' : 'holds'} the Throne and ${t.holders.length > 1 ? 'win' : 'wins'} the game.`);
    return;
  }
  const d = s.victory.domination;
  if (d.holders.length && d.streak >= V.domination.rounds) {
    win(s, ctx, { players: [...d.holders], reason: 'domination', round: s.round }, `${names(s, d.holders)} ${d.holders.length > 1 ? 'rule' : 'rules'} the land and ${d.holders.length > 1 ? 'win' : 'wins'} by Domination.`);
    return;
  }
  if (s.round >= s.roundLimit) {
    const ranked = [...s.players].sort((a, b) => b.score - a.score || a.seat - b.seat);
    const podium = ranked.slice(0, 3).map((p, i) => `${i + 1}. ${p.name} (${p.score})`).join(', ');
    win(s, ctx, { players: [ranked[0].id], reason: 'reckoning', round: s.round }, `The Reckoning: ${ranked[0].name} wins with the highest score. ${podium}.`);
  }
}
