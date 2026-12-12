// Bots plan from a PlayerView only (fog of war). The engine's rule helpers take a WarState, so the bot rebuilds a
// best-guess WarState from the view: its own player is exact, other players are filled from public info, places
// it cannot see keep their last known owner and no buildings or tribes. The bot only plans orders that this
// state accepts and that touch places it can see, so the real engine accepts them too.
import { mapIndex, emptyStock } from '../data';
import { NEUTRAL } from '../types';
import type { PlayerState, PlayerView, WarState } from '../types';
import { WAR } from '../data';
import { pairKey } from '../engine';

export function stateFromView(v: PlayerView): WarState {
  const idx = mapIndex(v.mapId);
  const players: PlayerState[] = v.players.map((pp) => {
    if (pp.id === v.me) return JSON.parse(JSON.stringify(v.self)) as PlayerState;
    return {
      id: pp.id, seat: pp.seat, name: pp.name, realm: pp.realm, kind: pp.kind, difficulty: pp.difficulty, personality: 'builder',
      capital: pp.capital, homeCapital: idx.capitals.get(pp.realm) ?? pp.capital ?? '', age: pp.age, population: pp.population,
      stock: emptyStock(), labor: emptyStock(), growth: true, research: 0, tech: { tools: 0, land: Math.max(0, pp.age - 2), naval: 0, air: 0 },
      landmarks: [...pp.landmarks], explored: [], chiefRespawn: 0, unpaidRounds: 0, starving: false, halfProductionUntil: 0,
      rebel: pp.rebel, rebelRespawn: 0, rebelTarget: null, missedRounds: 0, botControlled: pp.botControlled, score: pp.score,
    };
  });
  const provinces: WarState['provinces'] = {};
  const tribes: WarState['tribes'] = {};
  for (const [id, pv] of Object.entries(v.provinces)) {
    provinces[id] = { owner: pv.owner ?? NEUTRAL, buildings: [...(pv.buildings ?? [])], variant: pv.variant ?? null };
    if (pv.tribe) tribes[id] = { ...pv.tribe };
  }
  // Unseen wild places that started with a garrison are assumed to still have one (Crown, isles).
  for (const p of idx.map.provinces) {
    const pv = v.provinces[p.id];
    if (pv?.visible || provinces[p.id].owner !== NEUTRAL) continue;
    if (p.region === 'gate' || p.region === 'throne' || p.region === 'isle') tribes[p.id] ??= { kind: p.region, count: 1, lastGrowth: 0 };
  }
  // Peace cooldowns are not in the view: rebuild them from the news (peace news round + cooldown).
  const warBlockedUntil: Record<string, number> = {};
  for (const n of v.news) {
    if (n.kind === 'peace' && n.players?.length === 2) {
      const k = pairKey(n.players[0], n.players[1]);
      warBlockedUntil[k] = Math.max(warBlockedUntil[k] ?? 0, n.round + WAR.diplomacy.peaceCooldown);
    }
  }
  const self = v.self;
  return {
    version: 3,
    mapId: v.mapId,
    options: v.options,
    round: v.round,
    season: v.season,
    era: v.era,
    roundLimit: v.roundLimit,
    rng: (v.round * 7919 + self.seat * 104729) | 0,
    nextId: 1e9,
    players,
    provinces,
    units: v.units.map((u) => ({ ...u })),
    tribes,
    queues: {
      construction: v.queues.construction.map((j) => ({ ...j })),
      training: v.queues.training.map((j) => ({ ...j })),
      landmark: v.landmarksInProgress.map((j) => ({ ...j })),
    },
    prices: { ...v.prices },
    diplomacy: {
      stances: { ...v.diplomacy.stances },
      pendingWars: v.diplomacy.pendingWars.map((w) => ({ ...w })),
      warBlockedUntil,
      pacts: v.diplomacy.pacts.map((p) => ({ ...p })),
      alliances: v.diplomacy.alliances.map((a) => ({ ...a, members: [...a.members], leaving: [...a.leaving] })),
      offers: v.diplomacy.offers.map((o) => ({ ...o })),
      marks: { ...v.diplomacy.marks },
      leader: v.diplomacy.leader,
    },
    orders: {},
    ready: {},
    initiative: [...v.initiative],
    reports: {},
    news: v.news,
    victory: v.victory,
    winner: v.winner,
    stats: { battles: 0, captures: 0, starvation: 0, firstPvpBattle: null },
  };
}
