// Fog of war (spec 17): what one player can see. viewFor is what the UI, bots and online guests get.
import { ECONOMY, UNITS, mapIndex } from '../data';
import type { PlayerView, ProvinceView, PublicPlayer, WarState } from '../types';
import { allianceOf } from './diplomacy';
import { explore, playerById } from './state';

/** Places one player sees by themselves: own provinces and their neighbours, plus unit sight. */
function ownSight(s: WarState, playerId: string): Set<string> {
  const idx = mapIndex(s.mapId);
  const seen = new Set<string>();
  const spread = (from: string, radius: number) => {
    let frontier = [from];
    seen.add(from);
    for (let r = 0; r < radius; r++) {
      const next: string[] = [];
      for (const id of frontier) for (const n of idx.all.get(id) ?? []) if (!seen.has(n)) { seen.add(n); next.push(n); }
      frontier = next;
    }
  };
  for (const [id, ps] of Object.entries(s.provinces)) if (ps.owner === playerId) spread(id, 1);
  for (const u of s.units) if (u.owner === playerId) spread(u.at, UNITS[u.type].sight ?? 1);
  return seen;
}

/** Everything the player sees now (allies share vision). */
export function visibleTo(s: WarState, playerId: string): Set<string> {
  const al = allianceOf(s, playerId);
  const members = al ? al.members : [playerId];
  const out = new Set<string>();
  for (const m of members) for (const id of ownSight(s, m)) out.add(id);
  return out;
}

/** Remember what each player has seen (called at the end of each resolution and at setup). */
export function updateExplored(s: WarState) {
  for (const p of s.players) for (const id of visibleTo(s, p.id)) explore(p, id);
}

export function viewFor(s: WarState, playerId: string): PlayerView {
  const me = playerById(s, playerId);
  const idx = mapIndex(s.mapId);
  const visible = visibleTo(s, playerId);
  const explored = new Set(me.explored);
  const al = allianceOf(s, playerId);
  const friends = new Set(al ? al.members : [playerId]);
  const provinces: Record<string, ProvinceView> = {};
  for (const [id, ps] of Object.entries(s.provinces)) {
    const vis = visible.has(id);
    const view: ProvinceView = { visible: vis };
    if (vis || explored.has(id)) view.owner = ps.owner;
    if (vis) {
      view.buildings = [...ps.buildings];
      view.variant = ps.variant;
      if (s.tribes[id]) view.tribe = { ...s.tribes[id] };
    }
    provinces[id] = view;
  }
  const counts = new Map<string, number>();
  for (const ps of Object.values(s.provinces)) counts.set(ps.owner, (counts.get(ps.owner) ?? 0) + 1);
  const players: PublicPlayer[] = s.players.map((p) => ({
    id: p.id, seat: p.seat, name: p.name, realm: p.realm, kind: p.kind, difficulty: p.difficulty, age: p.age, capital: p.capital,
    provinces: counts.get(p.id) ?? 0, population: p.population, score: p.score, landmarks: [...p.landmarks], rebel: p.rebel,
    traitor: (s.diplomacy.marks[p.id]?.traitorUntil ?? 0) >= s.round, leader: s.diplomacy.leader === p.id, ready: !!s.ready[p.id],
    botControlled: p.botControlled,
  }));
  const mine = <T extends { player: string }>(list: T[]) => list.filter((j) => j.player === playerId).map((j) => ({ ...j }));
  const tips = ECONOMY.onboarding as Record<string, string>;
  return JSON.parse(JSON.stringify({
    me: playerId,
    mapId: s.mapId,
    options: s.options,
    round: s.round,
    season: s.season,
    era: s.era,
    roundLimit: s.roundLimit,
    self: me,
    players,
    provinces,
    units: s.units.filter((u) => friends.has(u.owner) || visible.has(u.at)),
    visibleSeas: idx.map.seas.map((z) => z.id).filter((z) => visible.has(z)),
    queues: { construction: mine(s.queues.construction), training: mine(s.queues.training), landmark: mine(s.queues.landmark) },
    landmarksInProgress: s.queues.landmark,
    prices: s.prices,
    diplomacy: {
      stances: s.diplomacy.stances,
      pendingWars: s.diplomacy.pendingWars,
      pacts: s.diplomacy.pacts,
      alliances: s.diplomacy.alliances,
      offers: s.diplomacy.offers.filter((o) => o.from === playerId || o.to === playerId),
      marks: s.diplomacy.marks,
      leader: s.diplomacy.leader,
    },
    orders: s.orders[playerId] ?? [],
    ready: !!s.ready[playerId],
    initiative: s.initiative,
    report: s.reports[playerId] ?? null,
    news: s.news,
    victory: s.victory,
    winner: s.winner,
    tip: s.options.tips && tips[String(s.round)] ? tips[String(s.round)] : null,
  } satisfies PlayerView));
}
