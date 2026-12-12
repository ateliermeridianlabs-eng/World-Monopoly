// Art: Nano Banana images listed in src/war/art-manifest.json (written by scripts/import-war-art.mjs), with an
// emoji fallback for everything that has no image yet. Paths are relative to the public root (assets/).
import ART from '../art-manifest.json';
import type { BuildingType, Resource, TribeKind, UnitType } from '../types';
import { esc } from './dom';

const manifest = ART as Partial<Record<'units' | 'buildings' | 'resources' | 'emblems' | 'screens' | 'landmarks', string[]>>;
const has = (group: keyof typeof manifest, file: string) => (manifest[group] ?? []).includes(file);

export const UNIT_EMOJI: Record<UnitType, string> = {
  chief: '👑', scout: '🧭', clubman: '🪓', raft: '🛶', spearman: '🔱', archer: '🏹', galley: '⛵', swordsman: '⚔️',
  cavalry: '🐎', catapult: '🪨', frigate: '🚢', infantry: '🪖', artillery: '💣', transport: '🛳️', destroyer: '⚓',
  tank: '🛡️', submarine: '🐋', carrier: '🛫', fighter: '✈️', bomber: '🛩️',
};

export const BUILDING_EMOJI: Record<BuildingType, string> = {
  campfire: '🔥', hut: '🛖', farm: '🌾', lumberCamp: '🪵', quarry: '⛏️', storehouse: '📦', dock: '⚓', palisade: '🚧',
  house: '🏠', townHall: '🏛️', barracks: '⛺', mine: '⚒️', market: '🏪', walls: '🧱', library: '📚', workshop: '🔧',
  stable: '🐴', factory: '🏭', oilWell: '🛢️', rareMine: '💎', airbase: '🛬', lab: '🔬',
};

export const RES_EMOJI: Record<Resource | 'people' | 'research' | 'command' | 'crews', string> = {
  food: '🍖', wood: '🪵', stone: '🪨', metal: '⛓️', gold: '🪙', oil: '🛢️', rare: '💎',
  people: '👥', research: '🔬', command: '🎖️', crews: '👷',
};

export const TRIBE_EMOJI: Record<TribeKind, string> = { den: '🐺', camp: '🏕️', gate: '🗿', isle: '🏝️', throne: '🏰' };

export const TERRAIN_EMOJI: Record<string, string> = {
  capital: '🔥', plains: '🌾', forest: '🌲', hills: '⛰️', mountain: '🏔️', coast: '🏖️', oil: '🛢️', rare: '💎', isle: '🏝️', throne: '👑',
};

export const SEASON_EMOJI = ['🌱', '☀️', '🍂', '❄️'];

// Files the importer writes (kebab-case names) for engine ids.
const UNIT_FILE: Partial<Record<UnitType, string>> = {};
for (const t of Object.keys(UNIT_EMOJI) as UnitType[]) UNIT_FILE[t] = t;
const BUILDING_FILE: Partial<Record<BuildingType, string>> = {
  campfire: 'campfire', hut: 'hut', farm: 'farm', lumberCamp: 'lumber-camp', quarry: 'quarry', storehouse: 'storehouse',
  dock: 'dock', palisade: 'palisade', house: 'house', townHall: 'town-hall', barracks: 'barracks', mine: 'mine', market: 'market',
  walls: 'walls', library: 'library', workshop: 'workshop', stable: 'stable', factory: 'factory', oilWell: 'oil-well',
  rareMine: 'rare-earth-mine', airbase: 'airbase', lab: 'lab',
};
const RES_FILE: Record<string, string> = {
  food: 'food', wood: 'wood', stone: 'stone', metal: 'metals', gold: 'money', oil: 'oil', rare: 'rare-earths', research: 'research', people: 'population',
  season0: 'season-spring', season1: 'season-summer', season2: 'season-autumn', season3: 'season-winter',
};

const img = (src: string, alt: string, cls: string) => `<img class="${cls}" src="${esc(src)}" alt="${esc(alt)}" loading="lazy">`;
const emo = (e: string, title: string, cls: string) => `<span class="${cls} emo" role="img" aria-label="${esc(title)}">${e}</span>`;

export function unitIcon(t: UnitType, name: string = t, cls = 'ico'): string {
  const f = UNIT_FILE[t];
  return f && has('units', f) ? img(`./war/units/${f}.webp`, name, cls) : emo(UNIT_EMOJI[t] ?? '•', name, cls);
}

export function buildingIcon(b: BuildingType, name: string = b, cls = 'ico'): string {
  const f = BUILDING_FILE[b];
  return f && has('buildings', f) ? img(`./war/buildings/${f}.webp`, name, cls) : emo(BUILDING_EMOJI[b] ?? '•', name, cls);
}

export function resIcon(r: keyof typeof RES_EMOJI, name: string = r, cls = 'ico'): string {
  const f = RES_FILE[r];
  return f && has('resources', f) ? img(`./war/resources/${f}.webp`, name, cls) : emo(RES_EMOJI[r] ?? '•', name, cls);
}

/** Emoji only (for SVG text where images would be heavy at 191 provinces). */
export const unitEmoji = (t: UnitType) => UNIT_EMOJI[t] ?? '•';

const TRIBE_FILE: Record<TribeKind, [string, string]> = {
  den: ['units', 'wolves'], camp: ['buildings', 'tribe-camp'], gate: ['buildings', 'crown-gate'], isle: ['buildings', 'isle'], throne: ['buildings', 'throne'],
};

export function tribeIcon(k: TribeKind, name: string = k, cls = 'ico'): string {
  const [dir, f] = TRIBE_FILE[k];
  return has(dir as 'units', f) ? img(`./war/${dir}/${f}.webp`, name, cls) : emo(TRIBE_EMOJI[k], name, cls);
}

/** Landmark art by landmark id (granaryMound -> granary-mound.webp), emoji fallback. */
export function landmarkIcon(id: string, name: string = id, cls = 'ico'): string {
  const f = id.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
  return has('landmarks', f) ? img(`./war/landmarks/${f}.webp`, name, cls) : emo('🗿', name, cls);
}

/** Season icon (art or emoji). */
export function seasonIcon(season: number, name: string): string {
  const f = RES_FILE[`season${season}`];
  return f && has('resources', f) ? img(`./war/resources/${f}.webp`, name, 'ico') : emo(SEASON_EMOJI[season], name, 'ico');
}
