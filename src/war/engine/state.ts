// Game setup and small shared helpers over WarState.
import { nextRandom, randomInt } from '../../engine/rng';
import {
  AGES, BUILDINGS, DEFAULT_MAP_ID, ECONOMY, PACES, UNITS, WAR, emptyStock, mapIndex, registerMap,
} from '../data';
import { NEUTRAL } from '../types';
import type {
  Cost, Difficulty, GameOptions, MapDef, PaceId, Personality, PlayerSetup, PlayerState, Resource, Stock, Unit, UnitType,
  VariantKind, WarState,
} from '../types';

export class WarError extends Error {}

export const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

export interface CreateOptions extends Partial<GameOptions> {
  /** Run on this map (registered on the fly). Default: options.mapId or the generated Crown of Ten. */
  map?: MapDef;
}

const PERSONALITIES: Personality[] = ['builder', 'warlord', 'merchant'];

/** Scale a Standard-pace round number to the game's pace (protection, era clock, Reckoning ...). */
export function paceRound(s: { options: GameOptions }, standardRound: number): number {
  return Math.max(1, Math.round(standardRound * PACES[s.options.pace].roundScale));
}

/** Scale a cost by the pace (buildings, age-ups, research). Units are not scaled. */
export function paceCost(s: { options: GameOptions }, cost: Cost): Cost {
  const k = PACES[s.options.pace].costScale;
  if (k === 1) return { ...cost };
  const out: Cost = {};
  for (const [r, v] of Object.entries(cost) as [Resource, number][]) out[r] = Math.max(1, Math.round(v * k));
  return out;
}

/** One-way mix of the seed (murmur3 finalizer): differs per game, reveals nothing usable about the RNG. */
function saltFromSeed(seed: number): number {
  let h = (seed ^ 0x9e3779b9) | 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

export function createGame(setup: PlayerSetup[], seed: number, options: CreateOptions = {}): WarState {
  if (options.map) registerMap(options.map);
  const mapId = options.map?.id ?? options.mapId ?? DEFAULT_MAP_ID;
  const idx = mapIndex(mapId);
  const homelands = idx.map.homelands;
  if (setup.length < 1) throw new WarError('Pick at least 1 player.');
  if (setup.length > homelands.length) throw new WarError(`This map has room for ${homelands.length} players.`);
  const pace: PaceId = options.pace ?? 'standard';
  const opts: GameOptions = {
    pace,
    timer: options.timer ?? null,
    openLands: options.openLands ?? false,
    mapId,
    tips: options.tips ?? true,
    botSalt: saltFromSeed(seed),
  };

  const s: WarState = {
    version: 3,
    mapId,
    options: opts,
    round: 1,
    season: 0,
    era: 1,
    roundLimit: PACES[pace].rounds,
    rng: seed | 0,
    nextId: 1,
    players: [],
    provinces: {},
    units: [],
    tribes: {},
    queues: { construction: [], training: [], landmark: [] },
    prices: { ...(ECONOMY.market.basePrice as Record<string, number>) } as WarState['prices'],
    diplomacy: { stances: {}, pendingWars: [], warBlockedUntil: {}, pacts: [], alliances: [], offers: [], marks: {}, leader: null },
    orders: {},
    ready: {},
    initiative: [],
    reports: {},
    news: [],
    victory: { throne: { holders: [], streak: 0 }, domination: { holders: [], streak: 0 } },
    winner: null,
    stats: { battles: 0, captures: 0, starvation: 0, firstPvpBattle: null },
  };

  for (const p of idx.map.provinces) s.provinces[p.id] = { owner: NEUTRAL, buildings: [], variant: null };

  const usedRealms = new Set<string>();
  setup.forEach((ps, i) => {
    const realm = ps.realm ?? homelands.find((h, k) => k >= i && !usedRealms.has(h) && !setup.some((x) => x.realm === h)) ??
      homelands.find((h) => !usedRealms.has(h) && !setup.some((x) => x.realm === h));
    if (!realm || usedRealms.has(realm) || !idx.capitals.has(realm)) throw new WarError(`No free homeland for ${ps.name}.`);
    usedRealms.add(realm);
    const capital = idx.capitals.get(realm)!;
    const st = ECONOMY.start;
    const stock: Stock = { ...emptyStock(), ...(st.stock as Cost) };
    const labor = { ...emptyStock(), ...(st.labor as Cost) };
    const player: PlayerState = {
      id: `p${i + 1}`,
      seat: i,
      name: ps.name,
      realm,
      kind: ps.kind,
      difficulty: ps.difficulty ?? ('normal' as Difficulty),
      personality: ps.personality ?? PERSONALITIES[randomInt(s, PERSONALITIES.length)],
      capital,
      homeCapital: capital,
      age: 1,
      population: st.population,
      stock,
      labor,
      growth: st.growth,
      research: 0,
      tech: { tools: 0, land: 0, naval: 0, air: 0 },
      landmarks: [],
      explored: [],
      chiefRespawn: 0,
      unpaidRounds: 0,
      starving: false,
      halfProductionUntil: 0,
      rebel: false,
      rebelRespawn: 0,
      rebelTarget: null,
      missedRounds: 0,
      botControlled: false,
      score: 0,
    };
    s.players.push(player);
    s.provinces[capital] = { owner: player.id, buildings: [...(st.buildings as WarState['provinces'][string]['buildings'])], variant: null };
    for (const t of st.units as UnitType[]) addUnit(s, t, player.id, capital, 1);
  });

  placeVariation(s);
  placeTribes(s);
  for (const p of s.players) revealAround(s, p, p.capital!, ECONOMY.start.revealRadius);
  // Crown silhouette: everyone knows where the Throne and the gates are.
  for (const p of s.players) {
    for (const prov of idx.map.provinces) if (prov.region === 'throne' || prov.region === 'gate') explore(p, prov.id);
  }
  s.initiative = initiativeFor(s);
  for (const p of s.players) s.ready[p.id] = false;
  return s;
}

/**
 * Seeded variation (spec 15.1): one draw per bonus kind, used as slot k mod n in every homeland, where n is that
 * realm's number of candidates (homelands have different terrain, so the lists differ in length).
 */
function placeVariation(s: WarState) {
  const idx = mapIndex(s.mapId);
  const kinds: VariantKind[] = ['riverPlains', 'gameForest', 'richOre'];
  for (const kind of kinds) {
    const draw = randomInt(s, 60);
    for (const realm of idx.map.homelands) {
      const list = idx.map.variantSlots[realm]?.[kind] ?? [];
      if (!list.length) continue;
      const id = list[draw % list.length];
      if (id && s.provinces[id]) s.provinces[id].variant = kind;
    }
  }
}

function pickK(s: WarState, n: number, k: number): number[] {
  const all = Array.from({ length: n }, (_, i) => i);
  for (let i = all.length - 1; i > 0; i--) {
    const j = randomInt(s, i + 1);
    [all[i], all[j]] = [all[j], all[i]];
  }
  return all.slice(0, Math.min(k, n)).sort((a, b) => a - b);
}

/** Initial neutral garrisons (spec 11). Dens are placed with the same template slots in every homeland. */
function placeTribes(s: WarState) {
  const idx = mapIndex(s.mapId);
  const T = WAR.tribes;
  const sample = idx.map.variantSlots[idx.map.homelands[0]];
  const denSlots = pickK(s, sample?.dens?.length ?? 0, T.densPerHomeland);
  const seated = new Set(s.players.map((p) => p.realm));
  for (const realm of idx.map.homelands) {
    for (const k of denSlots) {
      const id = idx.map.variantSlots[realm]?.dens?.[k];
      if (id && s.provinces[id]?.owner === NEUTRAL) s.tribes[id] = { kind: 'den', count: T.den.count, lastGrowth: 0 };
    }
    // Open lands: an unseated homeland's capital holds a camp.
    if (!seated.has(realm)) {
      const cap = idx.capitals.get(realm);
      if (cap) s.tribes[cap] = { kind: 'camp', count: T.camp.count, lastGrowth: 0 };
    }
  }
  const gapSize = idx.map.gaps[0]?.length ?? 0;
  const free = gapSize ? randomInt(s, gapSize) : -1;
  for (const gap of idx.map.gaps) {
    gap.forEach((id, k) => {
      if (k !== free && Object.keys(s.tribes).filter((t) => gap.includes(t)).length < T.campsPerGap) {
        s.tribes[id] = { kind: 'camp', count: T.camp.count, lastGrowth: 0 };
      }
    });
  }
  for (const p of idx.map.provinces) {
    if (p.region === 'gate') s.tribes[p.id] = { kind: 'gate', count: T.gate.count, lastGrowth: 0 };
    if (p.region === 'isle') s.tribes[p.id] = { kind: 'isle', count: T.isle.count, lastGrowth: 0 };
    if (p.region === 'throne') s.tribes[p.id] = { kind: 'throne', count: T.throne.count, lastGrowth: 0 };
  }
}

// ---------- helpers ----------

export function addUnit(s: WarState, type: UnitType, owner: string, at: string, readyRound = s.round + 1): Unit {
  const u: Unit = { id: s.nextId++, type, owner, at, readyRound, hits: 0 };
  s.units.push(u);
  return u;
}

export const playerById = (s: WarState, id: string): PlayerState => {
  const p = s.players.find((x) => x.id === id);
  if (!p) throw new WarError(`Unknown player ${id}.`);
  return p;
};

export const ownedProvinces = (s: WarState, playerId: string): string[] =>
  Object.keys(s.provinces).filter((id) => s.provinces[id].owner === playerId);

export const unitsOf = (s: WarState, playerId: string): Unit[] => s.units.filter((u) => u.owner === playerId);

export function explore(p: PlayerState, id: string) {
  if (!p.explored.includes(id)) p.explored.push(id);
}

export function revealAround(s: WarState, p: PlayerState, at: string, radius: number) {
  const idx = mapIndex(s.mapId);
  let frontier = [at];
  explore(p, at);
  for (let r = 0; r < radius; r++) {
    const next: string[] = [];
    for (const id of frontier) for (const n of idx.all.get(id) ?? []) if (!p.explored.includes(n)) { explore(p, n); next.push(n); }
    frontier = next;
  }
}

/** Initiative starts at seat (round mod players) and goes round the table. Rebels act last. */
export function initiativeFor(s: WarState): string[] {
  const n = s.players.length;
  const order: string[] = [];
  for (let k = 0; k < n; k++) order.push(s.players[(s.round - 1 + k) % n].id);
  const normal = order.filter((id) => !s.players.find((p) => p.id === id)!.rebel);
  const rebels = order.filter((id) => s.players.find((p) => p.id === id)!.rebel);
  return [...normal, ...rebels];
}

export const ageDef = (age: number) => AGES[age - 1];
export const buildingDef = (b: keyof typeof BUILDINGS) => BUILDINGS[b];
export const unitDef = (t: UnitType) => UNITS[t];
export const random = (s: WarState) => nextRandom(s);

export function addCost(a: Cost, b: Cost, k = 1): Cost {
  const out: Cost = { ...a };
  for (const [r, v] of Object.entries(b) as [Resource, number][]) out[r] = (out[r] ?? 0) + v * k;
  return out;
}

export function canAfford(stock: Stock, cost: Cost): boolean {
  return (Object.entries(cost) as [Resource, number][]).every(([r, v]) => stock[r] >= v - 1e-9);
}

export function pay(stock: Stock, cost: Cost) {
  for (const [r, v] of Object.entries(cost) as [Resource, number][]) stock[r] -= v;
}

export function gain(stock: Stock, cost: Cost, k = 1) {
  for (const [r, v] of Object.entries(cost) as [Resource, number][]) stock[r] += v * k;
}

export function costText(cost: Cost): string {
  const parts = (Object.entries(cost) as [Resource, number][]).filter(([, v]) => v).map(([r, v]) => `${Math.round(v * 100) / 100} ${ECONOMY.resourceNames[r]}`);
  return parts.length ? parts.join(', ') : 'free';
}
