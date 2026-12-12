// Builds data/war/map.json, the Crown of Ten map, from data/war/map-template.json and data/war/realms.json.
// The template describes one slice (one homeland, the march to the next realm, its Crown gate, isle and sea).
// This script rotates it once per realm, stitches the links, draws every province as the Voronoi cell of its
// seed point (seeded jitter, noisy borders) and fails if the drawn borders differ from the template links.
// Run: npm run war-map [-- --out path]. CI checks the output is up to date. Fairness: scripts/check-war-map.mjs.
import { readFileSync, writeFileSync } from 'node:fs';

const read = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'));
const T = read('data/war/map-template.json');
const { realms } = read('data/war/realms.json');
const N = T.seats;
if (realms.length !== N) throw new Error(`realms.json has ${realms.length} realms, template wants ${N}`);
const { rRef, outerRadius: OUT, jitter, edgeNoise } = T.frame;
const outArg = process.argv.indexOf('--out');
const outPath = outArg > 0 ? process.argv[outArg + 1] : new URL('../data/war/map.json', import.meta.url);

// ---------- seeded random ----------
function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
function rng(seed) {
  let a = typeof seed === 'number' ? seed : hashStr(seed);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- ids and names ----------
const seatOf = (s) => ((s % N) + N) % N;
const realmAt = (s) => realms[seatOf(s)];
const homeIds = new Set(T.homeland.map((c) => c.id));
const TERRAINS = new Set(['plains', 'forest', 'hills', 'mountain', 'coast', 'oil', 'rare']);
for (const r of realms) for (const k of Object.keys(r.land ?? {})) if (!homeIds.has(k)) throw new Error(`${r.id} land: ${k} is not a homeland template id`);
const marchIds = new Set(T.march.map((c) => c.id));
/** Global id of a template id in slice s. */
function gid(local, s) {
  const r = realmAt(s);
  if (local === 'throne') return 'throne';
  if (homeIds.has(local)) return `${r.id}-${local}`;
  if (marchIds.has(local)) return `${r.id}-${realmAt(s + 1).id}-${local}`;
  if (local === 'gate' || local === 'isle' || local === 'sea') return `${local}-${r.id}`;
  throw new Error(`unknown template id ${local}`);
}
/** Resolve a template reference such as "tor@-1" seen from slice s. */
function ref(text, s) {
  const [local, off] = text.split('@');
  return gid(local, s + (off ? Number(off) : 0));
}
function nameOf(pattern, s) {
  const r = realmAt(s);
  return pattern.replace('{name}', r.name).replace('{root}', r.root).replace('{wild}', r.wild).replace('{isle}', r.isle).replace('{sea}', r.sea);
}

// ---------- seeds ----------
const toXY = ([x, y], s) => {
  const a = (s * 2 * Math.PI) / N + x / rRef - Math.PI / 2;
  const r = rRef + y;
  return [r * Math.cos(a), r * Math.sin(a)];
};
const rand = rng(T.frame.seed);
const seeds = [{ id: 'throne', kind: 'land', p: [0, 0], seat: null }];
for (let s = 0; s < N; s++) {
  const add = (id, kind, at, wobble) => {
    const [x, y] = at;
    const jx = wobble ? (rand() * 2 - 1) * jitter : 0, jy = wobble ? (rand() * 2 - 1) * jitter : 0;
    seeds.push({ id, kind, p: toXY([x + jx, y + jy], s), seat: s });
  };
  for (const c of T.homeland) add(gid(c.id, s), 'land', c.at, true);
  for (const c of T.march) add(gid(c.id, s), 'land', c.at, true);
  add(gid('gate', s), 'land', T.gate.at, false);
  T.fillers.forEach((f, k) => add(`${f.kind}-${s}-${k}`, f.kind, f.at, f.kind !== 'sea'));
}

// ---------- Voronoi cells by half-plane clipping ----------
const NEAR = 130;
function clip(poly, a, b) {
  const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, nx = b[0] - a[0], ny = b[1] - a[1];
  const f = (p) => (p[0] - mx) * nx + (p[1] - my) * ny;
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const P = poly[i], Q = poly[(i + 1) % poly.length], fp = f(P), fq = f(Q);
    if (fp <= 0) out.push(P);
    if ((fp < 0 && fq > 0) || (fp > 0 && fq < 0)) {
      const t = fp / (fp - fq);
      out.push([P[0] + t * (Q[0] - P[0]), P[1] + t * (Q[1] - P[1])]);
    }
  }
  return out;
}
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const ring = Array.from({ length: 180 }, (_, i) => [OUT * Math.cos((i / 180) * 2 * Math.PI), OUT * Math.sin((i / 180) * 2 * Math.PI)]);
const near = seeds.map((s, i) => seeds.map((_, j) => j).filter((j) => j !== i && dist(seeds[j].p, s.p) < NEAR));
const cells = seeds.map((s, i) => near[i].reduce((poly, j) => clip(poly, s.p, seeds[j].p), ring));

// Label each cell edge with the seed on its other side (-1 = map edge).
function edgeOwner(i, p, q) {
  const a = seeds[i].p;
  let best = -1, bestErr = 1e-6;
  for (const j of near[i]) {
    const b = seeds[j].p;
    const nl = dist(a, b);
    const f = (v) => Math.abs(((v[0] - (a[0] + b[0]) / 2) * (b[0] - a[0]) + (v[1] - (a[1] + b[1]) / 2) * (b[1] - a[1])) / nl);
    const e = Math.max(f(p), f(q));
    if (e < bestErr) { bestErr = e; best = j; }
  }
  return best;
}
const edges = cells.map((poly, i) => poly.map((p, k) => {
  const q = poly[(k + 1) % poly.length];
  return { p, q, j: edgeOwner(i, p, q), len: dist(p, q) };
}));

// ---------- check drawn borders against the template ----------
const seedIndex = new Map(seeds.map((s, i) => [s.id, i]));
const shared = new Map(); // "i,j" (i<j) -> border length
edges.forEach((list, i) => list.forEach((e) => {
  if (e.j < 0 || e.len < 1e-9) return;
  const k = i < e.j ? `${i},${e.j}` : `${e.j},${i}`;
  shared.set(k, Math.max(shared.get(k) ?? 0, e.len));
}));
const borderLen = (a, b) => {
  const i = seedIndex.get(a), j = seedIndex.get(b);
  return shared.get(i < j ? `${i},${j}` : `${j},${i}`) ?? 0;
};

// Province records (without geometry yet).
const provinces = [];
const regionOf = { homeland: 'homeland', march: 'march' };
for (let s = 0; s < N; s++) {
  const r = realmAt(s);
  for (const group of ['homeland', 'march']) {
    for (const c of T[group]) {
      // Per-realm landscape: realms.json land overrides the terrain (and name) of template homeland provinces.
      const o = group === 'homeland' ? r.land?.[c.id] : undefined;
      if (o && !TERRAINS.has(o.terrain)) throw new Error(`${r.id} land ${c.id}: unknown terrain ${o.terrain}`);
      if (o && c.id === 'capital') throw new Error(`${r.id} land: the capital cannot change terrain`);
      provinces.push({
        id: gid(c.id, s), name: nameOf(o?.name ?? c.name, s), region: regionOf[group], terrain: o?.terrain ?? c.terrain,
        feature: o && o.terrain !== c.terrain ? null : c.feature ?? null,
        realm: group === 'homeland' ? r.id : null, seat: group === 'homeland' ? s : null,
        between: group === 'march' ? [r.id, realmAt(s + 1).id] : undefined,
        template: c.id, capital: c.id === 'capital',
        links: c.links.map((l) => ref(l, s)), bridges: (c.bridges ?? []).map((l) => ref(l, s)),
        coast: (c.coast ?? []).map((l) => ref(l, s)),
      });
    }
  }
  provinces.push({
    id: gid('gate', s), name: nameOf(T.gate.name, s), region: 'gate', terrain: s % 2 === 0 ? T.gate.terrainEven : T.gate.terrainOdd,
    feature: s % 2 === 0 ? 'rich' : null, realm: null, seat: null, faces: r.id, template: 'gate', capital: false,
    links: T.gate.links.map((l) => ref(l, s)), bridges: T.gate.bridges.map((l) => ref(l, s)), coast: [],
  });
  provinces.push({
    id: gid('isle', s), name: nameOf(T.isle.name, s), region: 'isle', terrain: T.isle.terrain, feature: null,
    realm: null, seat: null, faces: r.id, template: 'isle', capital: false, links: [], bridges: [], coast: T.isle.coast.map((l) => ref(l, s)),
  });
}
provinces.push({
  id: 'throne', name: T.throne.name, region: 'throne', terrain: T.throne.terrain, feature: null, realm: null, seat: null,
  template: 'throne', capital: false, links: realms.map((_, s) => gid('gate', s)), bridges: [], coast: [],
});
const byId = new Map(provinces.map((p) => [p.id, p]));

const problems = [];
const MIN_LINK = 3, MAX_TOUCH = 0.5;
for (const p of provinces) {
  for (const l of [...p.links, ...p.bridges]) {
    const o = byId.get(l);
    if (!o) { problems.push(`${p.id} links unknown ${l}`); continue; }
    if (!o.links.includes(p.id) && !o.bridges.includes(p.id)) problems.push(`link ${p.id} -> ${l} is one way`);
  }
  if (p.region === 'isle') continue;
  for (const l of p.links) {
    const len = borderLen(p.id, l);
    if (len < MIN_LINK) problems.push(`${p.id} and ${l} are linked but their drawn border is ${len.toFixed(2)} long`);
  }
}
for (const [k, len] of shared) {
  const [i, j] = k.split(',').map(Number);
  const a = seeds[i], b = seeds[j];
  if (a.kind !== 'land' || b.kind !== 'land') continue;
  if (byId.get(a.id).links.includes(b.id)) continue;
  if (len > MAX_TOUCH) problems.push(`${a.id} and ${b.id} touch on the map (${len.toFixed(2)}) but are not linked`);
}
// Coast: a land cell touches open sea exactly when the template gives it a coast.
for (const p of provinces) {
  if (p.region === 'isle') continue;
  const i = seedIndex.get(p.id);
  const sea = edges[i].filter((e) => e.j >= 0 && seeds[e.j].kind === 'sea').reduce((t, e) => t + e.len, 0);
  if (p.coast.length && sea < MIN_LINK) problems.push(`${p.id} should be coastal but touches the sea for ${sea.toFixed(2)}`);
  if (!p.coast.length && sea > MAX_TOUCH) problems.push(`${p.id} touches the sea (${sea.toFixed(2)}) but has no coast`);
}
let minLink = Infinity, maxTouch = 0;
for (const p of provinces) if (p.region !== 'isle') for (const l of p.links) minLink = Math.min(minLink, borderLen(p.id, l));
for (const [k, len] of shared) {
  const [i, j] = k.split(',').map(Number);
  if (seeds[i].kind === 'land' && seeds[j].kind === 'land' && !byId.get(seeds[i].id).links.includes(seeds[j].id)) maxTouch = Math.max(maxTouch, len);
}
if (problems.length) {
  console.error(`war map: drawn borders do not match data/war/map-template.json:\n  ${problems.join('\n  ')}`);
  process.exit(1);
}

// ---------- noisy borders ----------
const vkey = (v) => `${v[0].toFixed(3)},${v[1].toFixed(3)}`;
const noisyCache = new Map();
const calm = new Set(); // cell pairs whose border stays straight because noise made a shape cross itself
/** Noisy polyline from a to b, identical (reversed) for both cells that share it. */
function noisy(a, b, i, j) {
  const ka = vkey(a), kb = vkey(b);
  const flip = ka > kb;
  const key = `${Math.min(i, j)}|${Math.max(i, j)}|${flip ? kb + ka : ka + kb}`;
  let pts = calm.has(`${Math.min(i, j)}|${Math.max(i, j)}`) ? [flip ? b : a, flip ? a : b] : noisyCache.get(key);
  if (!pts) {
    const [s, e] = flip ? [b, a] : [a, b];
    const r = rng(hashStr(key));
    pts = [s, e];
    let amp = edgeNoise * dist(s, e);
    while (pts.length < 2 + Math.min(15, Math.floor(dist(s, e) / 1.6))) {
      const next = [pts[0]];
      for (let k = 1; k < pts.length; k++) {
        const p = pts[k - 1], q = pts[k];
        const dx = q[0] - p[0], dy = q[1] - p[1], L = Math.hypot(dx, dy) || 1;
        const off = (r() * 2 - 1) * amp, t = 0.4 + r() * 0.2;
        next.push([p[0] + dx * t - (dy / L) * off, p[1] + dy * t + (dx / L) * off], q);
      }
      pts = next;
      amp *= 0.5;
    }
    noisyCache.set(key, pts);
  }
  return flip ? [...pts].reverse() : pts;
}
const round1 = (n) => Math.round(n * 10) / 10;
// Radial warp: squeeze the Crown Lake band so the lake does not dwarf the homelands. Monotonic, so borders keep their topology.
const { from: wA, to: wB, factor: wK } = T.frame.lakeSqueeze;
const warpR = (r) => (r <= wA ? r : r <= wB ? wA + (r - wA) * wK : r - (wB - wA) * (1 - wK));
const SIZE = warpR(OUT);
const shift = ([x, y]) => {
  const r = Math.hypot(x, y), k = r ? warpR(r) / r : 1;
  return [round1(x * k + SIZE), round1(y * k + SIZE)];
};
function cellPoly(i) {
  const out = [];
  for (const e of edges[i]) {
    if (e.len < 1e-6) continue;
    const pts = e.j >= 0 && seeds[e.j].kind !== 'sea' || seeds[i].kind === 'land' ? noisy(e.p, e.q, i, e.j) : [e.p, e.q];
    out.push(...pts.slice(0, -1));
  }
  const poly = out.map(shift);
  return poly.filter((v, k) => k === 0 || v[0] !== poly[k - 1][0] || v[1] !== poly[k - 1][1]);
}
function segDist(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}
const labelOf = (seedP, poly) => {
  const c = shift(seedP);
  const r = Math.min(...poly.map((a, k) => segDist(c, a, poly[(k + 1) % poly.length])));
  return { x: c[0], y: c[1], r: round1(r * 0.9) };
};
const noisyCircle = (center, radius, key) => {
  const r = rng(hashStr(key));
  const n = 28;
  const phases = [r() * 6.28, r() * 6.28, r() * 6.28];
  return Array.from({ length: n }, (_, k) => {
    const a = (k / n) * 2 * Math.PI;
    const rr = radius * (1 + 0.16 * Math.sin(2 * a + phases[0]) + 0.1 * Math.sin(3 * a + phases[1]) + 0.06 * Math.sin(5 * a + phases[2]));
    return shift([center[0] + rr * Math.cos(a), center[1] + rr * Math.sin(a)]);
  });
};

function crosses(a, b, c, d) {
  const o = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  return o(c, d, a) * o(c, d, b) < 0 && o(a, b, c) * o(a, b, d) < 0;
}
function simple(poly) {
  const n = poly.length;
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
    if (i === 0 && j === n - 1) continue;
    if (crosses(poly[i], poly[(i + 1) % n], poly[j], poly[(j + 1) % n])) return false;
  }
  return true;
}
// Calm the borders of any drawn cell that crosses itself, until every cell is a simple polygon.
for (let pass = 0; pass < 5; pass++) {
  const bad = seeds.map((s, i) => i).filter((i) => seeds[i].kind !== 'sea' && !simple(cellPoly(i)));
  if (!bad.length) break;
  for (const i of bad) for (const e of edges[i]) if (e.j >= 0) calm.add(`${Math.min(i, e.j)}|${Math.max(i, e.j)}`);
}

for (const p of provinces) {
  if (p.region === 'isle') {
    const s = realms.findIndex((r) => r.id === p.faces);
    const c = toXY(T.isle.at, s);
    p.poly = noisyCircle(c, T.isle.radius, p.id);
    p.label = { ...labelOf(c, p.poly) };
  } else {
    const i = seedIndex.get(p.id);
    p.poly = cellPoly(i);
    p.label = labelOf(seeds[i].p, p.poly);
  }
  p.slots = p.capital ? T.slots.capital : T.slots.default;
  p.defense = T.defense[p.terrain] ?? 0;
}

// Sea zones: one ring sector per realm, drawn under the land.
const seas = realms.map((r, s) => {
  const half = Math.PI / N, base = (s * 2 * Math.PI) / N - Math.PI / 2, steps = 12;
  const arc = (rad, from, to) => Array.from({ length: steps + 1 }, (_, k) => {
    const a = base + from + ((to - from) * k) / steps;
    return shift([rad * Math.cos(a), rad * Math.sin(a)]);
  });
  const poly = [...arc(T.sea.inner, -half, half), ...arc(OUT, half, -half)];
  const id = gid('sea', s);
  const lab = shift(toXY(T.sea.label, s));
  return {
    id, name: nameOf(T.sea.name, s), faces: r.id, poly, label: { x: lab[0], y: lab[1], r: 6 },
    links: T.sea.links.map((l) => ref(l, s)),
    coast: provinces.filter((p) => p.coast.includes(id)).map((p) => p.id),
    isle: gid('isle', s),
  };
});

// Decoration: Crown Lake water and ridges between realms (impassable, drawn only).
const decor = seeds.flatMap((s, i) => (s.kind === 'lake' || s.kind === 'ridge' ? [{ kind: s.kind, poly: cellPoly(i) }] : []));
// Causeways across the Crown Lake (bridge links), drawn from label to label.
const roads = [];
for (const p of provinces) for (const b of p.bridges) if (p.id < b) roads.push({ from: p.id, to: b, path: [[p.label.x, p.label.y], [byId.get(b).label.x, byId.get(b).label.y]] });

// Seeded bonus candidates per realm: every province of the matching terrain in this realm (template order), so a
// plains-rich realm has more places a river can run. The engine picks index k mod the list length per realm.
const v = T.variants;
const ofTerrain = (s, terrain) => T.homeland.map((c) => byId.get(gid(c.id, s))).filter((p) => p.terrain === terrain && !p.capital).map((p) => p.id);
const variantSlots = Object.fromEntries(realms.map((r, s) => [r.id, {
  riverPlains: ofTerrain(s, 'plains'),
  gameForest: ofTerrain(s, 'forest'),
  richOre: ofTerrain(s, 'hills'),
  dens: v.dens.map((l) => gid(l, s)),
}]));
// March provinces of each gap (gap i sits between realms i and i+1), in template order.
const gaps = realms.map((_, s) => v.gapOrder.map((l) => gid(l, s)));

const clean = (p) => {
  const o = {
    id: p.id, name: p.name, region: p.region, terrain: p.terrain, feature: p.feature, realm: p.realm, seat: p.seat, capital: p.capital,
    slots: p.slots, defense: p.defense, links: [...p.links, ...p.bridges].sort(), coast: p.coast,
  };
  if (p.bridges.length) o.bridges = p.bridges;
  if (p.between) o.between = p.between;
  if (p.faces) o.faces = p.faces;
  o.template = p.template;
  o.label = p.label;
  o.poly = p.poly;
  return o;
};
const regionOrder = ['homeland', 'march', 'gate', 'throne', 'isle'];
provinces.sort((a, b) => regionOrder.indexOf(a.region) - regionOrder.indexOf(b.region) || (a.seat ?? 99) - (b.seat ?? 99));
const json = (x) => JSON.stringify(x);
const out = `{
  "_note": "Generated by scripts/generate-war-map.mjs from data/war/map-template.json and data/war/realms.json. Do not edit by hand. Coordinates are map units, origin top left, the Throne at the center. links = land moves (bridges are causeways across the Crown Lake), coast = sea zones a province touches. Matches the MapDef type in src/war/types.ts. Homelands share one topology but each realm has its own terrain (realms.json land). variantSlots lists each realm's candidate provinces for seeded bonuses; the engine picks one index per list and uses it mod the list length in every realm.",
  "id": "crown",
  "name": "The Crown of Ten",
  "size": ${json({ width: round1(2 * SIZE), height: round1(2 * SIZE) })},
  "homelands": ${json(realms.map((r) => r.id))},
  "realms": ${json(realms.map((r, s) => ({ id: r.id, seat: s, capital: gid('capital', s), gate: gid('gate', s), sea: gid('sea', s), landscape: r.landscape ?? null })))},
  "provinces": [
${provinces.map((p) => `    ${json(clean(p))}`).join(',\n')}
  ],
  "seas": [
${seas.map((z) => `    ${json(z)}`).join(',\n')}
  ],
  "roads": ${json(roads)},
  "variantSlots": ${json(variantSlots)},
  "gaps": ${json(gaps)},
  "decor": [
${decor.map((d) => `    ${json(d)}`).join(',\n')}
  ]
}
`;
writeFileSync(outPath, out);
const count = (r) => provinces.filter((p) => p.region === r).length;
console.log(`war map: shortest linked border ${minLink.toFixed(1)}, longest unlinked touch ${maxTouch.toFixed(1)} (limits ${MIN_LINK} and ${MAX_TOUCH})`);
console.log(`war map: ${provinces.length} land provinces (${regionOrder.map((r) => `${count(r)} ${r}`).join(', ')}), ${seas.length} sea zones`);
