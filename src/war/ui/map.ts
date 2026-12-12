// SVG map: realm colors, fog, unit stacks with counts, queued move arrows, legal targets, pan and zoom.
// Geometry is drawn once; each update only rewrites fills and the dynamic layer.
import { ECONOMY, UNITS, mapIndex } from '../data';
import { NEUTRAL } from '../types';
import type { PlayerView, ProvinceDef, Terrain, Unit, UnitType } from '../types';
import { TERRAIN_EMOJI, TRIBE_EMOJI, unitEmoji } from './art';
import { clamp, esc } from './dom';
import { lookOf } from './helpers';

const NS = 'http://www.w3.org/2000/svg';

export const TERRAIN_COLOR: Record<Terrain, string> = {
  capital: '#e9dcae', plains: '#d9cf8a', forest: '#7fa267', hills: '#b59c73', mountain: '#a39a8c', coast: '#e3d6a4',
  oil: '#6f6857', rare: '#a68fc2', isle: '#d8c98f', throne: '#f2cf5b',
};

export const TERRAIN_NAME: Record<Terrain, string> = {
  capital: 'River camp (capital)', plains: 'Plains', forest: 'Forest', hills: 'Hills', mountain: 'Mountain pass', coast: 'Coast',
  oil: 'Oil field', rare: 'Rare vein', isle: 'Isle', throne: 'The Throne',
};

export function mix(a: string, b: string, t: number): string {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;
}

const pts = (poly: [number, number][]) => poly.map((p) => `${p[0]},${p[1]}`).join(' ');

export type Highlight = 'move' | 'attack';

export interface MapOverlay {
  selected: string | null;
  highlights: Map<string, Highlight>;
  /** Queued moves: from place, to place, attack? */
  arrows: { from: string; to: string; attack: boolean }[];
  /** Units picked in the army panel (drawn with a ring). */
  pickedAt: string | null;
}

interface RawMap {
  decor?: { kind: string; poly: [number, number][] }[];
  roads?: { path: [number, number][] }[];
  seas: { id: string; poly?: [number, number][] }[];
}

export class WarMap {
  readonly svg: SVGSVGElement;
  private dyn: SVGGElement;
  private polys = new Map<string, SVGPolygonElement>();
  private seaPolys = new Map<string, SVGElement>();
  private W: number;
  private H: number;
  private vb = { x: 0, y: 0, w: 0, h: 0 };
  private drag: { x: number; y: number; vx: number; vy: number; moved: boolean } | null = null;

  constructor(host: HTMLElement, private mapId: string, private onPick: (id: string) => void, raw?: unknown) {
    const idx = mapIndex(mapId);
    this.W = idx.map.size.width;
    this.H = idx.map.size.height;
    this.vb = { x: 0, y: 0, w: this.W, h: this.H };
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'warmap');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'Map of the Crown of Ten');
    const rm = (raw ?? idx.map) as RawMap;
    const s = Math.max(this.W, this.H) / 385; // stroke scale (fixture maps are 100 wide)
    const parts: string[] = [];
    parts.push(`<defs>
      <radialGradient id="wm-sea" cx="50%" cy="50%" r="50%"><stop offset="60%" stop-color="#2d6b8f"/><stop offset="100%" stop-color="#173f5c"/></radialGradient>
      <pattern id="wm-ridge" width="${6 * s}" height="${6 * s}" patternUnits="userSpaceOnUse"><rect width="${6 * s}" height="${6 * s}" fill="#6f6152"/><path d="M0 ${6 * s} L${3 * s} ${1.5 * s} L${6 * s} ${6 * s}" fill="#857563" stroke="#5a4e42" stroke-width="${0.4 * s}"/></pattern>
      <pattern id="wm-fog" width="${4 * s}" height="${4 * s}" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="${4 * s}" height="${4 * s}" fill="#1c2430" fill-opacity="0.38"/><line x1="0" y1="0" x2="0" y2="${4 * s}" stroke="#0d1218" stroke-opacity="0.5" stroke-width="${1.4 * s}"/></pattern>
      <marker id="wm-arrow" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="3" markerHeight="3" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#fff6dc"/></marker>
      <marker id="wm-arrow-atk" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="3" markerHeight="3" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#ff5a4a"/></marker>
    </defs>`);
    parts.push(`<rect x="${-this.W}" y="${-this.H}" width="${this.W * 3}" height="${this.H * 3}" fill="#0f2d44"/>`);
    parts.push(`<circle cx="${this.W / 2}" cy="${this.H / 2}" r="${this.W / 2}" fill="url(#wm-sea)"/>`);
    parts.push('<g class="seas">');
    for (const z of rm.seas) {
      if (z.poly) parts.push(`<polygon data-id="${esc(z.id)}" class="sea" points="${pts(z.poly)}" fill="#000" fill-opacity="0" stroke="#9cc6df" stroke-opacity="0.35" stroke-width="${0.6 * s}" stroke-dasharray="${3 * s} ${2 * s}"/>`);
    }
    parts.push('</g>');
    for (const d of rm.decor ?? []) parts.push(`<polygon points="${pts(d.poly)}" fill="${d.kind === 'lake' ? '#5b98be' : 'url(#wm-ridge)'}" stroke="${d.kind === 'lake' ? '#5b98be' : '#6f6152'}" stroke-width="${0.6 * s}" pointer-events="none"/>`);
    parts.push('<g class="provs">');
    for (const p of idx.map.provinces) parts.push(`<polygon data-id="${esc(p.id)}" class="prov" points="${pts(p.poly)}" stroke-linejoin="round"/>`);
    parts.push('</g>');
    for (const r of rm.roads ?? []) {
      const [a, b] = r.path;
      parts.push(`<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="#4a3b28" stroke-width="${3.4 * s}" stroke-linecap="round" pointer-events="none"/>`);
      parts.push(`<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="#d8c08a" stroke-width="${2 * s}" stroke-linecap="round" stroke-dasharray="${2 * s} ${1.2 * s}" pointer-events="none"/>`);
    }
    parts.push('<g class="fog" pointer-events="none"></g>');
    parts.push('<g class="labels" pointer-events="none">');
    for (const p of idx.map.provinces) parts.push(this.labelSvg(p, s));
    for (const z of idx.map.seas) {
      parts.push(`<text class="sea-label" x="${z.label.x}" y="${z.label.y}" font-size="${3.6 * s}" text-anchor="middle">${esc(z.name)}</text>`);
    }
    parts.push('</g>');
    // Sea zone click targets for maps without sea polygons (the test fixture).
    for (const z of idx.map.seas) {
      if (!rm.seas.find((x) => x.id === z.id)?.poly) parts.push(`<circle data-id="${esc(z.id)}" class="sea" cx="${z.label.x}" cy="${z.label.y}" r="${7 * s}" fill="#9cc6df" fill-opacity="0.12" stroke="#9cc6df" stroke-opacity="0.5" stroke-width="${0.5 * s}"/>`);
    }
    parts.push('<g class="dyn"></g>');
    parts.push(`<rect class="winter-tint" x="${-this.W}" y="${-this.H}" width="${this.W * 3}" height="${this.H * 3}" fill="#e8f4ff" pointer-events="none"/>`);
    svg.innerHTML = parts.join('');
    this.svg = svg;
    this.dyn = svg.querySelector('g.dyn')!;
    svg.querySelectorAll<SVGPolygonElement>('polygon.prov').forEach((el) => this.polys.set(el.dataset.id!, el));
    svg.querySelectorAll<SVGElement>('.sea').forEach((el) => this.seaPolys.set(el.getAttribute('data-id')!, el));
    host.appendChild(svg);
    this.bindInput();
    this.apply();
  }

  private labelSvg(p: ProvinceDef, s: number): string {
    const big = p.region === 'throne' ? 2.6 : p.region === 'gate' ? 1.6 : 1;
    const { x, y } = p.label;
    if (p.capital) {
      return `<g class="lbl cap" data-for="${esc(p.id)}"><circle class="cap-ring" cx="${x}" cy="${y - 1 * s}" r="${5.2 * s}" stroke-width="${0.9 * s}"/><text class="cap-letter" x="${x}" y="${y + 0.9 * s}" font-size="${6 * s}" text-anchor="middle"></text><text class="pname" x="${x}" y="${y + 8.6 * s}" font-size="${3.6 * s}" font-weight="700" text-anchor="middle">${esc(p.name)}</text></g>`;
    }
    return `<g class="lbl" data-for="${esc(p.id)}"><text x="${x}" y="${y - 0.6 * big * s}" font-size="${4.2 * big * s}" text-anchor="middle" class="emo">${TERRAIN_EMOJI[p.terrain] ?? ''}</text><text class="pname" x="${x}" y="${y + 3.2 * big * s}" font-size="${2.3 * Math.min(big, 1.6) * s}" text-anchor="middle">${esc(p.name)}</text></g>`;
  }

  /** Recolor and redraw dynamic things for this view. */
  update(v: PlayerView, o: MapOverlay) {
    const idx = mapIndex(this.mapId);
    const s = Math.max(this.W, this.H) / 385;
    const fog: string[] = [];
    for (const p of idx.map.provinces) {
      const el = this.polys.get(p.id)!;
      const pv = v.provinces[p.id];
      const known = pv?.owner !== undefined;
      const base = TERRAIN_COLOR[p.terrain] ?? '#ccc';
      let fill = base;
      let stroke = '#4b4436';
      let sw = 0.6;
      if (!known) {
        fill = mix(base, '#3a4654', 0.72);
        stroke = '#11161c';
      } else if (pv.owner && pv.owner !== NEUTRAL) {
        const look = lookOf(v, pv.owner);
        fill = mix(base, look.color, pv.owner === v.me ? 0.5 : 0.62);
        stroke = mix(look.color, '#000000', 0.4);
        sw = 1.1;
      } else if (p.region === 'march') fill = mix(base, '#8a7f6a', 0.25);
      el.setAttribute('fill', fill);
      el.setAttribute('stroke', stroke);
      el.setAttribute('stroke-width', String(sw * s));
      el.classList.toggle('unknown', !known);
      const h = o.highlights.get(p.id);
      el.classList.toggle('hl-move', h === 'move');
      el.classList.toggle('hl-attack', h === 'attack');
      el.classList.toggle('selected', o.selected === p.id);
      if (known && !pv.visible) fog.push(`<polygon points="${pts(p.poly)}" fill="url(#wm-fog)"/>`);
      const lbl = this.svg.querySelector<SVGGElement>(`g.lbl[data-for="${CSS.escape(p.id)}"]`);
      if (lbl) {
        lbl.classList.toggle('hidden', !known && p.region !== 'gate' && p.region !== 'throne');
        if (p.capital) {
          const owner = pv?.owner && pv.owner !== NEUTRAL ? pv.owner : null;
          const realmSeat = v.players.find((x) => x.realm === p.realm);
          const look = owner ? lookOf(v, owner) : realmSeat ? lookOf(v, realmSeat.id) : { color: '#6b7280', emblem: '?' };
          lbl.querySelector('.cap-ring')!.setAttribute('fill', known ? look.color : '#39414b');
          lbl.querySelector('.cap-letter')!.textContent = known ? look.emblem : '?';
        }
      }
    }
    for (const [id, el] of this.seaPolys) {
      el.classList.toggle('hl-move', o.highlights.get(id) === 'move');
      el.classList.toggle('hl-attack', o.highlights.get(id) === 'attack');
      el.classList.toggle('selected', o.selected === id);
    }
    this.svg.querySelector('g.fog')!.innerHTML = fog.join('');
    this.svg.classList.toggle('winter', v.season === 3);

    // Dynamic layer: tribes, unit stacks, construction marks, arrows.
    const dyn: string[] = [];
    const at = (id: string) => idx.province.get(id)?.label ?? idx.sea.get(id)?.label ?? { x: 0, y: 0 };
    for (const [id, pv] of Object.entries(v.provinces)) {
      if (!pv.tribe || pv.tribe.count <= 0) continue;
      const { x, y } = at(id);
      const big = id === 'throne' || idx.province.get(id)?.region === 'throne' ? 2 : 1;
      dyn.push(`<g class="badge tribe" transform="translate(${x + 4.5 * s * big},${y - 4 * s * big})"><rect x="${-4.4 * s}" y="${-2.6 * s}" width="${8.8 * s}" height="${5.2 * s}" rx="${1.6 * s}" fill="#2a1f12" fill-opacity="0.85"/><text x="${-1.6 * s}" y="${1.5 * s}" font-size="${3.6 * s}" text-anchor="middle" class="emo">${TRIBE_EMOJI[pv.tribe.kind]}</text><text x="${2.4 * s}" y="${1.4 * s}" font-size="${3.2 * s}" text-anchor="middle" fill="#ffe1a8" font-weight="700">${pv.tribe.count}</text></g>`);
    }
    const stacks = new Map<string, Map<string, Unit[]>>();
    for (const u of v.units) {
      if (!stacks.has(u.at)) stacks.set(u.at, new Map());
      const m = stacks.get(u.at)!;
      if (!m.has(u.owner)) m.set(u.owner, []);
      m.get(u.owner)!.push(u);
    }
    for (const [place, byOwner] of stacks) {
      const { x, y } = at(place);
      let k = 0;
      for (const [owner, us] of byOwner) {
        const look = lookOf(v, owner);
        const lead = strongest(us);
        const cap = idx.province.get(place)?.capital;
        const dx = x - (byOwner.size - 1) * 4.75 * s + k * 9.5 * s + (cap ? 9 * s : 0);
        const dy = y + (idx.sea.has(place) ? 4 : cap ? -6 : 6.4) * s;
        const ring = o.pickedAt === place && owner === v.me ? ` stroke="#ffe66d" stroke-width="${0.9 * s}"` : ` stroke="#fff6dc" stroke-width="${0.4 * s}"`;
        dyn.push(`<g class="badge units${owner === v.me ? ' mine' : ''}" transform="translate(${dx},${dy})"><rect x="${-4.6 * s}" y="${-2.7 * s}" width="${9.2 * s}" height="${5.4 * s}" rx="${1.4 * s}" fill="${look.color}"${ring}/><text x="${-1.8 * s}" y="${1.5 * s}" font-size="${3.6 * s}" text-anchor="middle" class="emo">${unitEmoji(lead)}</text><text x="${2.5 * s}" y="${1.5 * s}" font-size="${3.3 * s}" text-anchor="middle" fill="#fff" font-weight="800" class="cnt">${us.length}</text></g>`);
        k++;
      }
    }
    for (const j of v.queues.construction) {
      const { x, y } = at(j.province);
      dyn.push(`<text x="${x - 6 * s}" y="${y - 3.5 * s}" font-size="${3.2 * s}" class="emo" pointer-events="none">🏗️</text>`);
    }
    for (const a of o.arrows) {
      const p1 = at(a.from);
      const p2 = at(a.to);
      const mx = (p1.x + p2.x) / 2 + (p2.y - p1.y) * 0.18;
      const my = (p1.y + p2.y) / 2 - (p2.x - p1.x) * 0.18;
      const color = a.attack ? '#ff5a4a' : '#fff6dc';
      dyn.push(`<path d="M${p1.x},${p1.y} Q${mx},${my} ${p2.x},${p2.y}" fill="none" stroke="#1b1208" stroke-width="${2.6 * s}" stroke-linecap="round" opacity="0.6"/>`);
      dyn.push(`<path d="M${p1.x},${p1.y} Q${mx},${my} ${p2.x},${p2.y}" fill="none" stroke="${color}" stroke-width="${1.3 * s}" stroke-dasharray="${2.4 * s} ${1.2 * s}" marker-end="url(#${a.attack ? 'wm-arrow-atk' : 'wm-arrow'})"/>`);
    }
    this.dyn.innerHTML = dyn.join('');
  }

  // ---------- pan and zoom ----------

  private apply() {
    this.svg.setAttribute('viewBox', `${this.vb.x} ${this.vb.y} ${this.vb.w} ${this.vb.h}`);
    this.svg.classList.toggle('zoomed', this.vb.w < this.W * 0.55);
  }

  zoom(factor: number, cx = this.vb.x + this.vb.w / 2, cy = this.vb.y + this.vb.h / 2) {
    const w = clamp(this.vb.w / factor, this.W * 0.12, this.W * 1.15);
    const k = w / this.vb.w;
    this.vb = { x: cx - (cx - this.vb.x) * k, y: cy - (cy - this.vb.y) * k, w, h: w * (this.H / this.W) };
    this.apply();
  }

  reset() {
    this.vb = { x: 0, y: 0, w: this.W, h: this.H };
    this.apply();
  }

  /** Center on a place at a zoom level (1 = whole map). */
  focus(id: string, level = 2.4) {
    const idx = mapIndex(this.mapId);
    const l = idx.province.get(id)?.label ?? idx.sea.get(id)?.label;
    if (!l) return;
    const w = this.W / level;
    const h = w * (this.H / this.W);
    this.vb = { x: l.x - w / 2, y: l.y - h / 2, w, h };
    this.apply();
  }

  private toMap(ev: { clientX: number; clientY: number }) {
    const r = this.svg.getBoundingClientRect();
    // preserveAspectRatio "xMidYMid meet": the shorter side decides the scale.
    const scale = Math.min(r.width / this.vb.w, r.height / this.vb.h);
    const ox = (r.width - this.vb.w * scale) / 2;
    const oy = (r.height - this.vb.h * scale) / 2;
    return { x: this.vb.x + (ev.clientX - r.left - ox) / scale, y: this.vb.y + (ev.clientY - r.top - oy) / scale, scale };
  }

  private bindInput() {
    this.svg.addEventListener('wheel', (ev) => {
      ev.preventDefault();
      const m = this.toMap(ev);
      this.zoom(ev.deltaY < 0 ? 1.2 : 1 / 1.2, m.x, m.y);
    }, { passive: false });
    this.svg.addEventListener('pointerdown', (ev) => {
      this.drag = { x: ev.clientX, y: ev.clientY, vx: this.vb.x, vy: this.vb.y, moved: false };
    });
    window.addEventListener('pointermove', (ev) => {
      if (!this.drag) return;
      const dx = ev.clientX - this.drag.x;
      const dy = ev.clientY - this.drag.y;
      if (!this.drag.moved && Math.hypot(dx, dy) < 5) return;
      this.drag.moved = true;
      this.svg.classList.add('dragging');
      const { scale } = this.toMap(ev);
      this.vb.x = this.drag.vx - dx / scale;
      this.vb.y = this.drag.vy - dy / scale;
      this.apply();
    });
    window.addEventListener('pointerup', (ev) => {
      const d = this.drag;
      this.drag = null;
      this.svg.classList.remove('dragging');
      if (!d || d.moved) return;
      const target = (ev.target as Element | null)?.closest?.('[data-id]');
      if (target && this.svg.contains(target)) this.onPick(target.getAttribute('data-id')!);
    });
  }
}

function strongest(us: Unit[]): UnitType {
  if (us.some((u) => u.type === 'chief')) return 'chief';
  return [...us].sort((a, b) => UNITS[b.type].attack + UNITS[b.type].defense - (UNITS[a.type].attack + UNITS[a.type].defense))[0].type;
}

export const SEASONS = ECONOMY.seasons.names as string[];
