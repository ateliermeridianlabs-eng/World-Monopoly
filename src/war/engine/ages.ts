// Ages and landmarks (spec 6) and research (Tools, Land, Naval, Air).
import { AGES, ECONOMY, TECH_TRACKS } from '../data';
import type { Cost, LandmarkChoice, LandmarkDef, LandmarkEffects, PlayerState, TechTrack, WarState } from '../types';
import type { RoundContext } from './context';
import { canAfford as afford, costText as ctext, paceCost, pay as payCost, playerById } from './state';
import { ownedBuildings, peopleCount } from './economy';
import { edgeCost, edgeNumber } from './realm';

/** Landmark definition by id. */
export function landmarkById(id: string): LandmarkDef | null {
  for (const a of AGES) for (const k of ['A', 'B'] as LandmarkChoice[]) if (a.landmarks?.[k]?.id === id) return a.landmarks[k];
  return null;
}

/** Landmarks only work while their builder holds the capital they were built in. */
export function hasLandmark(s: WarState, p: PlayerState, id: string): boolean {
  return p.landmarks.includes(id) && s.provinces[p.homeCapital]?.owner === p.id;
}

const EDGE_KEYS = new Set(['homeDefense', 'command', 'gold', 'research', 'sellSpread', 'unitMetalDiscount']);

/**
 * Sum of one numeric effect over the player's working landmarks plus their realm edge (homeDefense, command, gold,
 * research, unitMetalDiscount add up; sellSpread takes the best of the two).
 */
export function landmarkEffect(s: WarState, p: PlayerState, key: keyof LandmarkEffects): number {
  const edge = EDGE_KEYS.has(key) ? edgeNumber(p, key as 'command') : 0;
  if (key === 'sellSpread') return Math.max(landmarkOnly(s, p, key), edge);
  return landmarkOnly(s, p, key) + edge;
}

function landmarkOnly(s: WarState, p: PlayerState, key: keyof LandmarkEffects): number {
  let total = 0;
  for (const id of p.landmarks) {
    if (!hasLandmark(s, p, id)) continue;
    const v = landmarkById(id)?.effects[key];
    if (typeof v === 'number') total += v;
  }
  return total;
}

/** Sum of a Cost-shaped landmark effect (storage, workerBonus). */
export function landmarkCostEffect(s: WarState, p: PlayerState, key: 'storage' | 'workerBonus'): Cost {
  const out: Cost = { ...edgeCost(p, key) };
  for (const id of p.landmarks) {
    if (!hasLandmark(s, p, id)) continue;
    const v = landmarkById(id)?.effects[key];
    if (v) for (const [r, n] of Object.entries(v)) out[r as keyof Cost] = (out[r as keyof Cost] ?? 0) + (n as number);
  }
  return out;
}

const behind = (s: WarState, p: PlayerState) => p.age < s.era;

/** Cost of the next age-up, with pace scaling and the era-clock catch-up discount. */
export function ageCost(s: WarState, playerId: string): Cost {
  const p = playerById(s, playerId);
  const next = AGES[p.age];
  if (!next?.cost) return {};
  const cost = paceCost(s, next.cost);
  if (behind(s, p)) for (const k of Object.keys(cost) as (keyof Cost)[]) cost[k] = Math.round(cost[k]! * (1 - ECONOMY.eraClock.behindDiscount));
  return cost;
}

export function landmarkRounds(s: WarState, playerId: string): number {
  const p = playerById(s, playerId);
  const next = AGES[p.age];
  if (!next?.rounds) return 0;
  return Math.max(1, next.rounds - (behind(s, p) ? ECONOMY.eraClock.behindFaster : 0));
}

/** Why the player cannot start the next age now (requirements and landmark in progress; cost is checked separately). */
export function ageCheck(s: WarState, playerId: string): string | null {
  const p = playerById(s, playerId);
  if (p.rebel) return 'Rebels cannot advance.';
  const next = AGES[p.age];
  if (!next) return 'You are in the last age.';
  if (s.queues.landmark.some((j) => j.player === playerId)) return 'A landmark is already being built.';
  if (!p.capital || s.provinces[p.capital]?.owner !== playerId) return 'You need a capital to build a landmark.';
  const needs = next.needs ?? {};
  if (needs.population && peopleCount(s, p) < needs.population) return `Needs ${needs.population} people (you have ${peopleCount(s, p)}).`;
  const owned = Object.values(s.provinces).filter((x) => x.owner === playerId).length;
  if (needs.provinces && owned < needs.provinces) return `Needs ${needs.provinces} provinces (you have ${owned}).`;
  const have = ownedBuildings(s, playerId);
  for (const b of needs.buildings ?? []) if (!have.includes(b)) return `Needs a ${b === 'oilWell' ? 'oil well' : b}.`;
  for (const [r, v] of Object.entries(needs.stock ?? {})) if (p.stock[r as keyof Cost] < (v as number)) return `Needs ${v} ${ECONOMY.resourceNames[r as keyof Cost]} in stock.`;
  return null;
}

export function researchCost(s: WarState, playerId: string, track: TechTrack): number | null {
  const p = playerById(s, playerId);
  const lvl = p.tech[track];
  const base = ECONOMY.research.costs[lvl];
  if (base === undefined) return null;
  return Math.max(1, Math.round(base * (s.options.pace === 'standard' ? 1 : paceCostFactor(s))));
}

const paceCostFactor = (s: WarState) => paceCost(s, { food: 100 }).food! / 100;

export function researchCheck(s: WarState, playerId: string, track: TechTrack): string | null {
  const p = playerById(s, playerId);
  if (!TECH_TRACKS.includes(track)) return 'Unknown research track.';
  const def = (ECONOMY.research.tracks as Record<TechTrack, { name: string; minAge: number }>)[track];
  if (p.age < def.minAge) return `${def.name} opens in the ${AGES[def.minAge - 1].name} age.`;
  const cost = researchCost(s, playerId, track);
  if (cost === null) return `${def.name} is fully researched.`;
  if (p.research < cost) return `Needs ${cost} research points (you have ${p.research}).`;
  return null;
}

// ---------- starting and finishing ----------

export function startAgeCheck(s: WarState, playerId: string): string | null {
  const why = ageCheck(s, playerId);
  if (why) return why;
  const cost = ageCost(s, playerId);
  if (!afford(playerById(s, playerId).stock, cost)) return `Needs ${ctext(cost)}.`;
  return null;
}

export function startAge(s: WarState, playerId: string, choice: LandmarkChoice) {
  const p = playerById(s, playerId);
  const next = AGES[p.age];
  const cost = ageCost(s, playerId);
  payCost(p.stock, cost);
  const lm = next.landmarks![choice];
  s.queues.landmark.push({ player: playerId, age: next.id, choice, landmark: lm.id, roundsLeft: landmarkRounds(s, playerId), paid: cost });
}

export function spendResearch(s: WarState, playerId: string, track: TechTrack) {
  const p = playerById(s, playerId);
  p.research -= researchCost(s, playerId, track)!;
  p.tech[track]++;
}

/** Upkeep: advance landmarks; a finished landmark starts the new age. */
export function progressLandmarks(s: WarState, ctx: RoundContext) {
  const keep = [];
  for (const j of s.queues.landmark) {
    const p = playerById(s, j.player);
    if (!p.capital || s.provinces[p.capital]?.owner !== p.id) {
      keep.push(j); // paused while the capital is lost
      continue;
    }
    j.roundsLeft--;
    if (j.roundsLeft > 0) {
      keep.push(j);
      continue;
    }
    p.age = j.age;
    p.landmarks.push(j.landmark);
    const lm = landmarkById(j.landmark)!;
    const age = AGES[j.age - 1];
    ctx.event(p.id, { kind: 'age', text: `${lm.name} is complete. Welcome to the ${age.name} age.` });
    ctx.news({ kind: 'age', text: `${p.name} built the ${lm.name} and reached the ${age.name} age.`, players: [p.id] });
  }
  s.queues.landmark = keep;
}
