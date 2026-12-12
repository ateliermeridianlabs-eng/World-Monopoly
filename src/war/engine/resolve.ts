// Round resolution pipeline (spec 2).
import { ECONOMY } from '../data';
import type { WarState } from '../types';
import { createContext } from './context';
import { resolveDiplomacy } from './diplomacy';
import { emptyReport, resolveClaims, upkeep } from './economy';
import { updateExplored } from './fog';
import { driftPrices } from './market';
import { resolveMovement } from './movement';
import { resolveEconomyOrders } from './orders';
import { spawnRebels } from './rebels';
import { score } from './score';
import { eraForRound, seasonName, seasonOf } from './season';
import { clone, initiativeFor } from './state';
import { checkVictory } from './victory';

export function resolveRound(state: WarState): WarState {
  const s = clone(state);
  if (s.winner) return s;
  const { ctx, log } = createContext(s);
  s.initiative = initiativeFor(s);
  s.reports = {};
  for (const p of s.players) s.reports[p.id] = emptyReport(s.round);

  resolveDiplomacy(s, ctx); // 1 (war layer)
  resolveEconomyOrders(s, ctx); // 2
  resolveMovement(s, ctx); // 3 (war layer, battles included)
  resolveClaims(s, ctx);
  upkeep(s, ctx); // 4 (calls applySupply and growTribes from the war layer)
  for (const p of s.players) p.score = score(s, p.id);
  checkVictory(s, ctx); // 5 (war layer)
  spawnRebels(s, ctx);
  updateExplored(s);

  // Reports and news.
  for (const p of s.players) {
    const rep = s.reports[p.id];
    rep.events.push(...(log.events[p.id] ?? []));
    rep.battles.push(...(log.battles[p.id] ?? []));
  }
  // Next round.
  driftPrices(s);
  s.orders = {};
  if (!s.winner) {
    s.round++;
    s.season = seasonOf(s.round);
    const era = eraForRound(s, s.round);
    if (era > s.era) {
      s.era = era;
      log.news.push({ round: s.round, kind: 'era', text: `The world enters era ${era}: Crown garrisons grow stronger.` });
    }
    if (s.season === 3) log.news.push({ round: s.round, kind: 'season', text: 'Winter has come: food yields drop and fires need wood.' });
    else if (s.season === 2) log.news.push({ round: s.round, kind: 'season', text: `${seasonName(s.season)}: harvest time. Winter comes next round.` });
  }
  s.news = [...s.news, ...log.news].filter((n) => n.round > s.round - ECONOMY.news.keepRounds);
  s.initiative = initiativeFor(s);
  for (const p of s.players) s.ready[p.id] = false;
  return s;
}
