import { REALM_EDGES } from '../data';
// Realm names, colors and emblem letters. The map package writes data/war/realms.json; until it exists (or for
// the test fixture map) the UI falls back to a built-in palette so every seat still has a distinct look.
const files = import.meta.glob('../../../data/war/realms.json', { eager: true, import: 'default' }) as Record<string, unknown>;

export interface RealmLook {
  id: string;
  name: string;
  color: string;
  emblem: string;
  /** Name of the realm's land (Ember Hills ...), empty on test maps. */
  landscape?: string;
}

// Ten colors picked to stay distinct for common color-vision types; emblem letters carry the identity too.
const PALETTE = ['#e6194b', '#3cb4f0', '#f5c211', '#2fbf71', '#f58231', '#a26ee8', '#f032e6', '#1abc9c', '#c8a27a', '#8fa3ff'];
const NAMES = ['Ashvale', 'Brightmoor', 'Cindral', 'Duskmere', 'Embersky', 'Frosthold', 'Greywater', 'Hollowpine', 'Ironreach', 'Jadecliff'];

function fromFile(): RealmLook[] {
  const raw = Object.values(files)[0] as unknown;
  const list = Array.isArray(raw) ? raw : (raw as { realms?: unknown[] } | undefined)?.realms;
  if (!Array.isArray(list)) return [];
  return list
    .map((r) => r as Partial<RealmLook> & { emblemLetter?: string; letter?: string })
    .filter((r) => typeof r.id === 'string')
    .map((r, i) => ({
      id: r.id!,
      name: r.name ?? NAMES[i % NAMES.length],
      color: r.color ?? PALETTE[i % PALETTE.length],
      emblem: (r.emblem ?? r.emblemLetter ?? r.letter ?? r.name ?? NAMES[i % NAMES.length]).slice(0, 1).toUpperCase(),
      landscape: (r as { landscape?: string }).landscape ?? '',
    }));
}

const known = new Map(fromFile().map((r) => [r.id, r]));

/** Look for a realm id; `ringIndex` is its position in map.homelands (fallback palette order). */
export function realmLook(id: string, ringIndex: number): RealmLook {
  const r = known.get(id);
  if (r) return r;
  const i = ((ringIndex % PALETTE.length) + PALETTE.length) % PALETTE.length;
  return { id, name: NAMES[i], color: PALETTE[i], emblem: NAMES[i][0] };
}

export const NEUTRAL_COLOR = '#6b7280';

/** Short text of a realm's edge for the UI ("⚒️ Forgeborn: +1 metal ..."), or '' when the realm has none. */
export function edgeLine(realmId: string): string {
  const e = REALM_EDGES[realmId];
  return e ? `${e.icon ?? '★'} ${e.name}: ${e.text}` : '';
}

/** HTML badge for a realm's edge: icon and name, the full text on hover. */
export function edgeBadge(realmId: string, withName = true): string {
  const e = REALM_EDGES[realmId];
  if (!e) return '';
  const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  return `<span class="edge" title="${esc(`${e.name}: ${e.text}`)}">${e.icon ?? '★'}${withName ? ` ${esc(e.name)}` : ''}</span>`;
}
