// Score (spec 14): provinces, people, ages, landmarks, tech, enemy capitals, Throne, military value.
import { ECONOMY, UNITS, WAR, mapIndex } from '../data';
import type { Resource, WarState } from '../types';
import { peopleCount } from './economy';
import { playerById } from './state';

const PRICE: Record<Resource, number> = { ...(ECONOMY.market.basePrice as Record<Resource, number>), gold: 1 };

export function militaryValue(s: WarState, playerId: string): number {
  let v = 0;
  for (const u of s.units) {
    if (u.owner !== playerId || UNITS[u.type].command === 0) continue;
    for (const [r, n] of Object.entries(UNITS[u.type].cost) as [Resource, number][]) v += n * PRICE[r];
  }
  return v;
}

export function score(s: WarState, playerId: string): number {
  const p = playerById(s, playerId);
  const S = WAR.score;
  const idx = mapIndex(s.mapId);
  let provinces = 0, enemyCapitals = 0, throne = 0;
  for (const [id, ps] of Object.entries(s.provinces)) {
    if (ps.owner !== playerId) continue;
    provinces++;
    const def = idx.province.get(id);
    if (def?.region === 'throne') throne = 1;
    if (s.players.some((o) => o.id !== playerId && o.homeCapital === id)) enemyCapitals++;
  }
  const tech = Object.values(p.tech).reduce((a, b) => a + b, 0);
  return Math.floor(
    S.perProvince * provinces + S.perPerson * peopleCount(s, p) + S.perAgeAboveCamp * (p.age - 1) + S.perLandmark * p.landmarks.length +
      S.perTechLevel * tech + S.perEnemyCapital * enemyCapitals + S.throne * throne + militaryValue(s, playerId) / S.militaryDivisor,
  );
}
