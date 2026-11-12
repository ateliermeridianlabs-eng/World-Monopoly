import { RULES } from '../engine/data';
import type { Square } from '../engine/types';

const ICONS: Record<string, string> = {
  newYear: '🎆',
  event: '❓',
  disaster: '⚠️',
  airport: '✈️',
  highway: '🛣️',
  tax: '💰',
  city: '🏙️',
};

/** Emoji for a square. Only used as a fallback now that every special square has an SVG in assets/icons/. */
export function tileIcon(sq: Square) {
  if (sq.type === 'utility') return RULES.utilities.kinds.find((k) => k.id === sq.utility)!.icon;
  return ICONS[sq.type];
}

/** assets/icons/<id>.svg for each special square, keyed by square type (utilities by utility id). */
const ICON_FILES: Record<string, string> = {
  newYear: 'new-year',
  event: 'world-event',
  disaster: 'disaster',
  airport: 'airport',
  highway: 'highway',
  tax: 'tax',
  water: 'water',
  gas: 'gas',
  electricity: 'electricity',
  wifi: 'wifi',
};

function iconUrl(sq: Square) {
  const id = sq.type === 'utility' ? sq.utility : sq.type;
  const file = id && ICON_FILES[id];
  return file ? `${import.meta.env.BASE_URL}icons/${file}.svg` : null;
}

const attr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** An <img> that swaps itself for `fallback` html if the file fails to load (see installImageFallback). */
function img(src: string, cls: string, fallback: string) {
  return `<img class="${cls}" src="${src}" alt="" loading="lazy" decoding="async" data-fallback="${attr(fallback)}" />`;
}

/** Call once at startup: failed <img data-fallback> elements are replaced by their fallback markup. */
export function installImageFallback() {
  document.addEventListener(
    'error',
    (e) => {
      const el = e.target;
      if (el instanceof HTMLImageElement && el.dataset.fallback) el.outerHTML = el.dataset.fallback;
    },
    true,
  );
}

/** Small inline picture for lists and headings: the square's icon, or the city tile. */
export function tileBadge(sq: Square) {
  const src = sq.type === 'city' ? (sq.image ? `${import.meta.env.BASE_URL}${sq.image}` : null) : iconUrl(sq);
  const emoji = `<span class="badge-emoji" aria-hidden="true">${tileIcon(sq)}</span>`;
  return src ? img(src, 'badge', emoji) : emoji;
}

/** Initials for cities without art: "Cape Town" -> "CT", "Lagos" -> "LAG". */
function initials(name: string) {
  const words = name.split(/\s+/);
  return (words.length > 1 ? words.map((w) => w[0]).join('') : name.slice(0, 3)).toUpperCase();
}

export function tileArt(sq: Square) {
  if (sq.type === 'city') {
    const placeholder = `<span class="placeholder" aria-hidden="true">${initials(sq.name)}</span>`;
    return sq.image ? img(`${import.meta.env.BASE_URL}${sq.image}`, 'frame', placeholder) : placeholder;
  }
  const emoji = `<span class="icon" aria-hidden="true">${tileIcon(sq)}</span>`;
  const src = iconUrl(sq);
  return src ? img(src, 'frame', emoji) : emoji;
}

/**
 * Grid cell for a square on an n x n ring (n = size / 4 + 1).
 * New Year sits bottom-right; play runs left along the bottom, up the left, right along the top, down the right.
 */
export function boardPosition(index: number, size: number) {
  const side = size / 4;
  if (index <= side) return { row: side, col: side - index };
  if (index <= side * 2) return { row: side - (index - side), col: 0 };
  if (index <= side * 3) return { row: 0, col: index - side * 2 };
  return { row: index - side * 3, col: side };
}
