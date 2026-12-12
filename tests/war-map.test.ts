// The Crown of Ten map (game spec section 15): data/war/map.json must be up to date with its template and pass
// every structural and fairness check in scripts/check-war-map.mjs.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import map from '../data/war/map.json';
import realmsJson from '../data/war/realms.json';
import { REALM_EDGES } from '../src/war/data';

interface Province { id: string; region: string; terrain: string; realm: string | null; capital: boolean; links: string[]; coast: string[]; slots: number; defense: number }
const provinces = map.provinces as Province[];
const byId = new Map(provinces.map((p) => [p.id, p]));
const realms = realmsJson.realms;

function hops(from: string) {
  const d = new Map([[from, 0]]);
  const q = [from];
  while (q.length) {
    const cur = q.shift()!;
    for (const n of byId.get(cur)!.links) if (!d.has(n)) { d.set(n, d.get(cur)! + 1); q.push(n); }
  }
  return d;
}

describe('war map', () => {
  it('passes every check in scripts/check-war-map.mjs', () => {
    const out = execFileSync('node', ['scripts/check-war-map.mjs'], { encoding: 'utf8' });
    expect(out).toContain('war map check: all passed');
    expect(out).not.toContain('FAIL');
  });

  it('is reproducible: regenerating from the template gives the committed file', () => {
    const tmp = join(mkdtempSync(join(tmpdir(), 'war-map-')), 'map.json');
    execFileSync('node', ['scripts/generate-war-map.mjs', '--out', tmp], { encoding: 'utf8' });
    expect(readFileSync(tmp, 'utf8')).toBe(readFileSync('data/war/map.json', 'utf8'));
  });

  it('has 10 realms of 14 provinces, 30 marches, 10 gates, the Throne and 10 isles', () => {
    const count = (r: string) => provinces.filter((p) => p.region === r).length;
    expect(realms).toHaveLength(10);
    expect([count('homeland'), count('march'), count('gate'), count('throne'), count('isle')]).toEqual([140, 30, 10, 1, 10]);
    expect(map.seas).toHaveLength(10);
    for (const r of realms) expect(provinces.filter((p) => p.realm === r.id && p.capital)).toHaveLength(1);
  });

  it('gives every capital 5 slots, at least 2 rich food fields next to it, gate 2 and Throne 3 hops away', () => {
    for (const r of realms) {
      const cap = provinces.find((p) => p.realm === r.id && p.capital)!;
      expect(cap.slots).toBe(5);
      expect(cap.links).toHaveLength(6);
      expect(cap.links.filter((l) => ['plains', 'coast'].includes(byId.get(l)!.terrain)).length).toBeGreaterThanOrEqual(2);
      const d = hops(cap.id);
      expect(d.get(`gate-${r.id}`)).toBe(2);
      expect(d.get('throne')).toBe(3);
    }
  });

  it('makes every homeland different: no two realms have the same terrain layout, and every realm has an edge', () => {
    const layouts = realms.map((r) => provinces.filter((p) => p.realm === r.id).map((p) => p.terrain).join(','));
    expect(new Set(layouts).size).toBe(realms.length);
    for (const r of realms) expect(REALM_EDGES[r.id]?.text).toBeTruthy();
  });

  it('only mountain passes and hills give a defense bonus, and links are symmetric', () => {
    for (const p of provinces) {
      expect(p.defense).toBe(p.terrain === 'mountain' || p.terrain === 'hills' ? 1 : 0);
      for (const l of p.links) expect(byId.get(l)!.links).toContain(p.id);
    }
  });

  it('keeps isles off the land graph: reachable only by sea', () => {
    for (const p of provinces.filter((q) => q.region === 'isle')) {
      expect(p.links).toEqual([]);
      expect(p.coast).toHaveLength(1);
    }
  });
});
