// The UI only gets a fog-filtered PlayerView (from a local or an online controller). The engine's query helpers
// (production preview, build and train checks, legal moves ...) take a WarState, so this rebuilds a WarState that
// holds exactly what the viewer knows. Hidden things are left out: unknown provinces count as wild, other players
// have empty stocks. Only use it for the viewer's own previews and checks; the controller stays the authority.
import { emptyStock, mapIndex } from '../data';
import { NEUTRAL } from '../types';
import type { PlayerState, PlayerView, WarState } from '../types';

export function stateFromView(v: PlayerView): WarState {
  const idx = mapIndex(v.mapId);
  const players: PlayerState[] = v.players.map((pp) => {
    if (pp.id === v.me) return JSON.parse(JSON.stringify(v.self)) as PlayerState;
    return {
      id: pp.id, seat: pp.seat, name: pp.name, realm: pp.realm, kind: pp.kind, difficulty: pp.difficulty, personality: 'builder',
      capital: pp.capital, homeCapital: pp.capital ?? '', age: pp.age, population: pp.population, stock: emptyStock(),
      labor: emptyStock(), growth: true, research: 0, tech: { tools: 0, land: 0, naval: 0, air: 0 }, landmarks: [...pp.landmarks],
      explored: [], chiefRespawn: 0, unpaidRounds: 0, starving: false, halfProductionUntil: 0, rebel: pp.rebel, rebelRespawn: 0,
      rebelTarget: null, missedRounds: 0, botControlled: pp.botControlled, score: pp.score,
    };
  });
  const provinces: WarState['provinces'] = {};
  const tribes: WarState['tribes'] = {};
  for (const p of idx.map.provinces) {
    const pv = v.provinces[p.id];
    provinces[p.id] = { owner: pv?.owner ?? NEUTRAL, buildings: [...(pv?.buildings ?? [])], variant: pv?.variant ?? null };
    if (pv?.tribe) tribes[p.id] = { ...pv.tribe };
  }
  const ready: Record<string, boolean> = {};
  for (const pp of v.players) ready[pp.id] = pp.ready;
  return {
    version: 3,
    mapId: v.mapId,
    options: { ...v.options },
    round: v.round,
    season: v.season,
    era: v.era,
    roundLimit: v.roundLimit,
    rng: 1,
    nextId: 1 + Math.max(0, ...v.units.map((u) => u.id), ...v.queues.construction.map((j) => j.id), ...v.queues.training.map((j) => j.id)),
    players,
    provinces,
    units: JSON.parse(JSON.stringify(v.units)),
    tribes,
    queues: JSON.parse(JSON.stringify({ ...v.queues, landmark: v.landmarksInProgress })),
    prices: { ...v.prices },
    diplomacy: { ...JSON.parse(JSON.stringify(v.diplomacy)), warBlockedUntil: {} },
    orders: { [v.me]: JSON.parse(JSON.stringify(v.orders)) },
    ready,
    initiative: [...v.initiative],
    reports: {},
    news: [],
    victory: JSON.parse(JSON.stringify(v.victory)),
    winner: v.winner,
    stats: { battles: 0, captures: 0, starvation: 0, firstPvpBattle: null },
  };
}
