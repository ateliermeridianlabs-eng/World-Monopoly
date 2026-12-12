// Seasons (4-round year, spec 5) and the world era clock (spec 6).
import { ECONOMY } from '../data';
import type { Season, WarState } from '../types';
import { paceRound } from './state';

export const seasonOf = (round: number): Season => (((round - 1) % 4) + 4) % 4 as Season;
export const seasonName = (season: Season): string => ECONOMY.seasons.names[season];
export const SPRING = 0, SUMMER = 1, AUTUMN = 2, WINTER = 3;

/** Rounds until the next winter starts (0 while it is winter). */
export const roundsToWinter = (round: number): number => (WINTER - seasonOf(round) + 4) % 4;

/** World era for a round: 1 plus the number of era-clock thresholds reached (scaled by pace). */
export function eraForRound(s: Pick<WarState, 'options'>, round: number): number {
  let era = 1;
  for (const r of ECONOMY.eraClock.rounds) if (round >= paceRound(s, r)) era++;
  return Math.min(era, ECONOMY.ages.length);
}
