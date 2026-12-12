// War layer: battles (spec 10). Ten-sided die: each battle round every attacker hits on a roll below its attack,
// every defender on a roll below its defense; losses are removed at once, cheapest first (the Chief last).
// Up to 3 rounds; if both sides remain the attacker falls back. Defender bonuses (terrain, palisade or walls,
// the Chief) stack to +3; siege units ignore palisades and walls. Tech, landmarks, Leader pressure, Rebel
// grudges, Traitor marks, supply, hunger and unpaid upkeep modify as stated.
import { nextRandom } from '../../engine/rng';
import { BUILDINGS, UNITS, UNIT_RULES, WAR, hopDistance, mapIndex } from '../data';
import { NEUTRAL } from '../types';
import type { BattleReport, Domain, Resource, TechTrack, Unit, UnitType, WarState } from '../types';
import { landmarkEffect } from './ages';
import { edgeUnitBonus } from './realm';
import type { RoundContext } from './context';
import { isAtWar, isTraitor } from './diplomacy';
import { inSupply } from './supply';
import { tribeReward, tribeStrength } from './tribes';
import { costText, explore, gain, ownedProvinces, playerById } from './state';

const C = WAR.combat;

// ---------- unit values ----------

/** Casualty order value: base market value of the unit's cost. The Chief is always removed last. */
export function casualtyValue(type: UnitType | 'tribe'): number {
  if (type === 'tribe') return 0;
  if (type === 'chief') return 1e6;
  let v = 0;
  for (const [r, n] of Object.entries(UNITS[type].cost) as [Resource, number][]) v += n * ((C.casualtyPrice as Record<Resource, number>)[r] ?? 1);
  return v;
}

function trackFor(domain: Domain): TechTrack | null {
  for (const [track, domains] of Object.entries(WAR.tech.combatTracks)) if ((domains as string[]).includes(domain)) return track as TechTrack;
  return null;
}

/** Defender bonus of a province: terrain, palisade or walls (unless siege attacks), Chief present; capped. */
export function defenseBonus(s: WarState, at: string, defender: string | null, siegeAttack: boolean): number {
  const def = mapIndex(s.mapId).province.get(at);
  if (!def) return 0;
  let bonus = Math.max(def.defense ?? 0, (C.terrainDefense as Record<string, number>)[def.terrain] ?? 0);
  if (!siegeAttack) {
    let fort = 0;
    for (const b of s.provinces[at]?.buildings ?? []) fort = Math.max(fort, BUILDINGS[b].defense ?? 0);
    bonus += fort;
  }
  if (defender && s.units.some((u) => u.at === at && u.owner === defender && u.type === 'chief')) bonus += UNIT_RULES.chief.defenseAura ?? C.chiefDefense;
  return Math.min(C.maxDefenseBonus, bonus);
}

/**
 * Effective attack or defense of a unit in a place, with every modifier except the province defender bonus
 * (see defenseBonus). `against` is the opposing player (Leader pressure and Rebel grudges).
 */
export function unitStrength(s: WarState, unit: Unit, side: 'attack' | 'defense', at: string, against?: string): number {
  const def = UNITS[unit.type];
  const p = playerById(s, unit.owner);
  let v = def[side];
  if (side === 'attack' && def.noAttack) return 0;
  const track = trackFor(def.domain);
  if (track) v += (WAR.tech.bonus[p.tech[track]] ?? WAR.tech.bonus[WAR.tech.bonus.length - 1])[side];
  v += edgeUnitBonus(p, unit.type, def.domain, side);
  if (side === 'attack') {
    if (def.age <= 2) v += landmarkEffect(s, p, 'earlyUnitAttack');
    if (against && s.diplomacy.leader === against && isAtWar(s, unit.owner, against)) v += WAR.leader.attackBonus;
    if (against && p.rebel && p.rebelTarget === against) v += WAR.rebels.attackBonus;
  } else {
    if (s.provinces[at]?.owner === p.id) v += landmarkEffect(s, p, 'homeDefense');
    if (isTraitor(s, p.id)) v -= WAR.diplomacy.traitorDefense;
  }
  if (def.domain === 'land' && !inSupply(s, p.id, at)) v -= C.outOfSupplyPenalty;
  if (p.starving && def.people) v -= C.starvingPenalty;
  if (p.unpaidRounds > 0 && Object.keys(def.upkeep).length) v -= C.unpaidPenalty;
  return Math.max(0, Math.min(C.die, v));
}

// ---------- pure battle core ----------

export interface Fighter {
  id: number; // unit id, or -1 for tribe warriors
  type: UnitType | 'tribe';
  attack: number;
  defense: number;
  value: number;
  domain: Domain;
  hp: number;
  shipsOnly: boolean;
  siege: boolean;
  noAttack: boolean;
}

export interface BattleSetup {
  attackers: Fighter[];
  defenders: Fighter[];
  /** Walls absorb the first hit the attackers score. */
  absorbFirstHit: boolean;
  /** Bombard values fired once at the defenders before the battle (landings). */
  bombard: number[];
}

export interface BattleOutcome {
  attackers: Fighter[]; // survivors (hp updated)
  defenders: Fighter[];
  attackersLost: Fighter[];
  defendersLost: Fighter[];
  rounds: number;
  attackerWon: boolean;
}

const copyF = (f: Fighter): Fighter => ({ ...f });

function assignHits(targets: Fighter[], general: number, shipOnly: number, lost: Fighter[]) {
  const alive = () => targets.filter((t) => t.hp > 0).sort((a, b) => a.value - b.value || a.id - b.id);
  const hit = (pool: Fighter[], n: number) => {
    for (let i = 0; i < n; i++) {
      const t = pool.find((x) => x.hp > 0);
      if (!t) return;
      t.hp--;
      if (t.hp <= 0) lost.push(t);
    }
  };
  hit(alive().filter((t) => t.domain === 'sea'), shipOnly);
  hit(alive(), general);
}

function roll(side: Fighter[], key: 'attack' | 'defense', rng: { rng: number }) {
  let general = 0, shipOnly = 0;
  for (const f of side) {
    if (f.hp <= 0) continue;
    const v = key === 'attack' && f.noAttack ? 0 : f[key];
    if (Math.floor(nextRandom(rng) * C.die) < v) {
      if (f.shipsOnly) shipOnly++;
      else general++;
    }
  }
  return { general, shipOnly };
}

/** Run one battle on copies of the fighters. Deterministic for a given rng state. */
export function simulateBattle(setup: BattleSetup, rng: { rng: number }): BattleOutcome {
  const atk = setup.attackers.map(copyF);
  const dfn = setup.defenders.map(copyF);
  const attackersLost: Fighter[] = [];
  const defendersLost: Fighter[] = [];
  let absorb = setup.absorbFirstHit;
  // A defence of scouts alone (cannot fight back) is destroyed outright.
  if (dfn.length && dfn.every((d) => d.noAttack) && atk.some((a) => !a.noAttack)) {
    for (const d of dfn) { d.hp = 0; defendersLost.push(d); }
    return { attackers: atk, defenders: [], attackersLost, defendersLost, rounds: 0, attackerWon: true };
  }
  // Bombard.
  let bh = 0;
  for (const b of setup.bombard) if (Math.floor(nextRandom(rng) * C.die) < b) bh++;
  if (bh && absorb) { bh--; absorb = false; }
  assignHits(dfn, bh, 0, defendersLost);
  let rounds = 0;
  while (rounds < C.maxRounds && atk.some((f) => f.hp > 0) && dfn.some((f) => f.hp > 0)) {
    rounds++;
    const a = roll(atk, 'attack', rng);
    const d = roll(dfn, 'defense', rng);
    if (absorb && a.general + a.shipOnly > 0) {
      if (a.general > 0) a.general--;
      else a.shipOnly--;
      absorb = false;
    }
    assignHits(dfn, a.general, a.shipOnly, defendersLost);
    assignHits(atk, d.general, d.shipOnly, attackersLost);
  }
  const attackers = atk.filter((f) => f.hp > 0);
  const defenders = dfn.filter((f) => f.hp > 0);
  return { attackers, defenders, attackersLost, defendersLost, rounds, attackerWon: attackers.length > 0 && defenders.length === 0 };
}

// ---------- battle setup from the state ----------

export interface BattleInput {
  attacker: string; // player id
  units: Unit[]; // attacking units (still standing where they came from)
  at: string; // province or sea zone attacked
  from: string; // where the attackers came from (fall back here)
  /** Sea zone of a landing (bombard from the attacker's ships there). */
  landingZone?: string;
  /** Air strike: survivors return to `from`, never capture. */
  strike?: boolean;
}

/** Units at `at` that defend against this attacker (owners at war with the attacker). */
export function defendersAt(s: WarState, attacker: string, at: string): Unit[] {
  return s.units.filter((u) => u.at === at && u.owner !== attacker && isAtWar(s, attacker, u.owner));
}

function fighterOf(s: WarState, u: Unit, at: string, against: string, bonus: number): Fighter {
  const def = UNITS[u.type];
  return {
    id: u.id,
    type: u.type,
    attack: unitStrength(s, u, 'attack', at, against),
    defense: Math.min(C.die, unitStrength(s, u, 'defense', at, against) + bonus),
    value: casualtyValue(u.type),
    domain: def.domain,
    hp: Math.max(1, (def.hits ?? 1) - u.hits),
    shipsOnly: !!def.shipsOnly,
    siege: !!def.siege,
    noAttack: !!def.noAttack,
  };
}

function setupFor(s: WarState, input: BattleInput): { setup: BattleSetup; defenderId: string; defUnits: Unit[] } {
  const ps = s.provinces[input.at];
  const owner = ps?.owner ?? NEUTRAL;
  const defUnits = defendersAt(s, input.attacker, input.at);
  const defenderId = owner !== NEUTRAL && owner !== input.attacker ? owner : defUnits[0]?.owner ?? NEUTRAL;
  const siegeAttack = input.units.some((u) => UNITS[u.type].siege);
  const bonus = ps ? defenseBonus(s, input.at, defenderId === NEUTRAL ? null : defenderId, siegeAttack) : 0;
  const attackers = input.units.map((u) => fighterOf(s, u, input.at, defenderId, 0));
  const defenders = defUnits.map((u) => fighterOf(s, u, input.at, input.attacker, bonus));
  const tribe = s.tribes[input.at];
  if (tribe && tribe.count > 0) {
    const st = tribeStrength(s, tribe);
    const tBonus = WAR.tribes.terrainBonus ? Math.min(C.maxDefenseBonus, defenseBonus(s, input.at, null, siegeAttack)) : 0;
    for (let i = 0; i < tribe.count; i++) {
      defenders.push({ id: -1 - i, type: 'tribe', attack: st.attack, defense: Math.min(C.die, st.defense + tBonus), value: 0, domain: 'land', hp: 1, shipsOnly: false, siege: false, noAttack: false });
    }
  }
  const absorbFirstHit = !siegeAttack && !!ps && ps.buildings.some((b) => BUILDINGS[b].absorbsFirstHit);
  const bombard: number[] = [];
  if (input.landingZone) {
    for (const u of s.units) if (u.owner === input.attacker && u.at === input.landingZone && UNITS[u.type].bombard) bombard.push(UNITS[u.type].bombard!);
  }
  return { setup: { attackers, defenders, absorbFirstHit, bombard }, defenderId, defUnits };
}

/** Estimated attacker win chance (0..1) by simulating battles on the current state (does not change it). */
export function battleOdds(s: WarState, attacker: string, unitIds: number[], at: string, samples = 200): number {
  const units = s.units.filter((u) => unitIds.includes(u.id));
  if (!units.length) return 0;
  const { setup } = setupFor(s, { attacker, units, at, from: units[0].at });
  if (!setup.defenders.length) return 1;
  const rng = { rng: (s.rng ^ 0x5bd1e995) | 0 };
  let wins = 0;
  for (let i = 0; i < samples; i++) if (simulateBattle(setup, rng).attackerWon) wins++;
  return wins / samples;
}

// ---------- applying a battle ----------

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** Province changes hands (battle capture): capital loss, loot, court move, Crown news. */
export function captureProvince(s: WarState, ctx: RoundContext, at: string, taker: string) {
  const ps = s.provinces[at];
  const prev = ps.owner;
  const idx = mapIndex(s.mapId);
  const def = idx.province.get(at)!;
  const t = playerById(s, taker);
  ps.owner = taker;
  explore(t, at);
  ctx.event(taker, { kind: 'captured', text: `Captured ${def.name}.`, at });
  if (def.region === 'gate' || def.region === 'throne') ctx.news({ kind: 'crown', text: `${t.name} takes ${def.name}.`, players: [taker] });
  if (prev === NEUTRAL) return;
  const v = playerById(s, prev);
  v.rebelTarget = taker;
  ctx.event(prev, { kind: 'lost', text: `${t.name} captured ${def.name}.`, at });
  if (v.capital !== at) return;
  // Capital lost (spec 12).
  const L = WAR.capitalLoss;
  const loot: Partial<Record<Resource, number>> = {};
  for (const r of Object.keys(v.stock) as Resource[]) {
    if (r === 'gold') {
      v.stock.gold = Math.floor(v.stock.gold * (1 - L.goldLossShare));
      continue;
    }
    const n = Math.floor(v.stock[r] * L.lootShare);
    if (n > 0) { loot[r] = n; v.stock[r] -= n; }
  }
  gain(t.stock, loot);
  v.halfProductionUntil = s.round + L.halfProductionRounds;
  v.capital = null;
  ctx.news({ kind: 'capital', text: `${t.name} captured ${v.name}'s capital, ${def.name}.`, players: [taker, prev] });
  ctx.event(taker, { kind: 'captured', text: `Looted ${costText(loot)} from ${v.name}'s capital.`, at });
  ctx.event(prev, { kind: 'lost', text: `Your capital fell. Production is halved for ${L.halfProductionRounds} rounds and your landmarks are silent until you retake it.`, at });
  if (L.autoMoveToSettlement) {
    const settlements = ownedProvinces(s, prev)
      .filter((id) => s.provinces[id].buildings.includes('townHall'))
      .sort((a, b) => hopDistance(s.mapId, at, a) - hopDistance(s.mapId, at, b) || (a < b ? -1 : 1));
    if (settlements[0]) {
      v.capital = settlements[0];
      ctx.news({ kind: 'capital', text: `${v.name} moved the court to ${idx.province.get(settlements[0])!.name}.`, players: [prev] });
    } else if (ownedProvinces(s, prev).length) {
      ctx.event(prev, { kind: 'info', text: `Pick a new capital (free in a settlement, or ${costText(L.newCapitalCost)} anywhere).` });
    }
  }
}

/**
 * Fight one battle and apply it: remove losses, clear tribes (with reward), capture or move in, or fall back.
 * The attacking units must still stand at input.from. Returns the report (also sent to ctx).
 */
export function fightBattle(s: WarState, ctx: RoundContext, input: BattleInput): BattleReport {
  const { setup, defenderId } = setupFor(s, input);
  const out = simulateBattle(setup, s);
  const idx = mapIndex(s.mapId);
  const placeName = idx.province.get(input.at)?.name ?? idx.sea.get(input.at)?.name ?? input.at;
  // Losses and damage.
  const dead = new Set<number>([...out.attackersLost, ...out.defendersLost].filter((f) => f.id >= 0).map((f) => f.id));
  const hp = new Map<number, number>();
  for (const f of [...out.attackers, ...out.defenders]) if (f.id >= 0) hp.set(f.id, f.hp);
  const attackerLost = out.attackersLost.map((f) => f.type as UnitType);
  const defenderLost = out.defendersLost.filter((f) => f.type !== 'tribe').map((f) => f.type as UnitType);
  const tribeLost = out.defendersLost.filter((f) => f.type === 'tribe').length;
  s.units = s.units.filter((u) => !dead.has(u.id));
  for (const u of s.units) if (hp.has(u.id)) u.hits = Math.max(0, (UNITS[u.type].hits ?? 1) - hp.get(u.id)!);
  const tribe = s.tribes[input.at];
  let cleared = false;
  if (tribe) {
    tribe.count -= tribeLost;
    if (tribe.count <= 0) {
      delete s.tribes[input.at];
      cleared = true;
      const reward = tribeReward(s, tribe.kind);
      gain(playerById(s, input.attacker).stock, reward);
      ctx.event(input.attacker, { kind: 'cleared', text: `Cleared the ${tribe.kind === 'den' ? 'wolf den' : tribe.kind === 'camp' ? 'tribe camp' : 'garrison'} in ${placeName}: +${costText(reward)}.`, at: input.at });
    }
  }
  // Movement after the battle.
  const survivors = s.units.filter((u) => input.units.some((x) => x.id === u.id));
  let captured = false;
  if (out.attackerWon && !input.strike) {
    const ps = s.provinces[input.at];
    const enemyOwned = !!ps && ps.owner !== NEUTRAL && ps.owner !== input.attacker;
    const canCapture = survivors.some((u) => UNITS[u.type].domain === 'land' && !UNITS[u.type].siege);
    if (!enemyOwned || canCapture) {
      for (const u of survivors) u.at = input.at;
      if (enemyOwned) {
        captureProvince(s, ctx, input.at, input.attacker);
        captured = true;
      }
    }
  }
  const report: BattleReport = {
    at: input.at,
    attacker: input.attacker,
    defender: defenderId,
    attackerLost,
    defenderLost,
    ...(tribeLost ? { tribeLost } : {}),
    rounds: out.rounds,
    attackerWon: out.attackerWon,
    captured,
  };
  ctx.battle(report);
  const a = playerById(s, input.attacker);
  const dName = defenderId === NEUTRAL ? 'the defenders' : playerById(s, defenderId).name;
  const result = out.attackerWon ? (captured ? 'won and captured it' : cleared ? 'won and cleared it' : input.strike ? 'won the strike' : 'won') : 'were driven back';
  ctx.event(input.attacker, {
    kind: 'battle',
    text: `Battle at ${placeName} against ${dName}: you ${result}. Lost ${plural(attackerLost.length, 'unit')}, killed ${plural(defenderLost.length + tribeLost, 'enemy')}.`,
    at: input.at,
  });
  if (defenderId !== NEUTRAL) {
    ctx.event(defenderId, {
      kind: 'battle',
      text: `${a.name} attacked ${placeName}: ${out.attackerWon ? (captured ? 'it fell' : 'your units there were destroyed') : 'you held'}. Lost ${plural(defenderLost.length, 'unit')}, killed ${plural(attackerLost.length, 'enemy')}.`,
      at: input.at,
    });
  }
  return report;
}

export const _internal = { setupFor };
