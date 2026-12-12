// RoundContext: how every resolution step (core and war layer) reports what happened.
// resolveRound creates one per round and turns it into reports and news at the end.
import type { BattleReport, NewsItem, RoundEvent, WarState } from '../types';
import { NEUTRAL } from '../types';

export interface RoundContext {
  readonly round: number;
  /** Add a line to one player's round report. */
  event(playerId: string, event: RoundEvent): void;
  /** Record a battle in both sides' reports and in the stats. */
  battle(report: BattleReport): void;
  /** Add a world news item (everyone sees it). */
  news(item: Omit<NewsItem, 'round'>): void;
}

export interface ContextLog {
  events: Record<string, RoundEvent[]>;
  battles: Record<string, BattleReport[]>;
  news: NewsItem[];
}

export function createContext(s: WarState): { ctx: RoundContext; log: ContextLog } {
  const log: ContextLog = { events: {}, battles: {}, news: [] };
  const push = <T>(bag: Record<string, T[]>, id: string, v: T) => {
    if (id === NEUTRAL) return;
    (bag[id] ??= []).push(v);
  };
  const ctx: RoundContext = {
    round: s.round,
    event: (playerId, event) => push(log.events, playerId, event),
    battle: (b) => {
      push(log.battles, b.attacker, b);
      if (b.defender !== b.attacker) push(log.battles, b.defender, b);
      s.stats.battles++;
      if (b.captured) s.stats.captures++;
      if (s.stats.firstPvpBattle === null && b.attacker !== NEUTRAL && b.defender !== NEUTRAL) s.stats.firstPvpBattle = s.round;
    },
    news: (item) => log.news.push({ ...item, round: s.round }),
  };
  return { ctx, log };
}
