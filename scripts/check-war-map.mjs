// Structural and fairness checks for data/war/map.json (game spec section 15.2). Homelands differ in terrain and edge;
// fairness is checked on total value per seat (land plus edge) and on identical distances. Exits 1 on any failure.
// Run: npm run war-map-check   (or: node scripts/check-war-map.mjs [path/to/map.json])
// The bot-simulation part of 15.2 (seat win shares, first contact) lives in the bot package (npm run war-sim).
import { readFileSync } from 'node:fs';

const path = process.argv[2] ?? new URL('../data/war/map.json', import.meta.url);
const map = JSON.parse(readFileSync(path, 'utf8'));
const { realms } = JSON.parse(readFileSync(new URL('../data/war/realms.json', import.meta.url), 'utf8'));

const failures = [];
const passed = [];
function check(name, problems) {
  if (problems.length) failures.push(`${name}:\n    ${problems.slice(0, 12).join('\n    ')}${problems.length > 12 ? `\n    ... and ${problems.length - 12} more` : ''}`);
  else passed.push(name);
}

const P = map.provinces;
const byId = new Map(P.map((p) => [p.id, p]));
const seaById = new Map(map.seas.map((z) => [z.id, z]));
const N = realms.length;
const seatRealm = (s) => realms[((s % N) + N) % N].id;
const capitalOf = (realm) => P.find((p) => p.capital && p.realm === realm);

// ---------- structure ----------
{
  const pr = [];
  const ids = [...P.map((p) => p.id), ...map.seas.map((z) => z.id)];
  if (new Set(ids).size !== ids.length) pr.push('duplicate ids');
  const want = { homeland: 14 * N, march: 3 * N, gate: N, throne: 1, isle: N };
  for (const [r, n] of Object.entries(want)) {
    const got = P.filter((p) => p.region === r).length;
    if (got !== n) pr.push(`${r}: ${got} provinces, want ${n}`);
  }
  if (P.length !== 191) pr.push(`${P.length} land provinces, want 191`);
  if (map.seas.length !== N) pr.push(`${map.seas.length} sea zones, want ${N}`);
  for (const r of realms) {
    const home = P.filter((p) => p.realm === r.id);
    if (home.length !== 14) pr.push(`${r.id} has ${home.length} homeland provinces`);
    const caps = home.filter((p) => p.capital);
    if (caps.length !== 1) pr.push(`${r.id} has ${caps.length} capitals`);
    else if (caps[0].slots !== 5) pr.push(`${r.id} capital has ${caps[0].slots} slots, want 5`);
  }
  check('Province count per region matches the spec table (140 / 30 / 10 / 1 / 10, 10 sea zones)', pr);
}
{
  const pr = [];
  for (const p of P) {
    for (const l of p.links) {
      const o = byId.get(l);
      if (!o) pr.push(`${p.id} links unknown ${l}`);
      else if (!o.links.includes(p.id)) pr.push(`${p.id} -> ${l} is one way`);
      if (l === p.id) pr.push(`${p.id} links itself`);
    }
    if (p.region === 'isle' && p.links.length) pr.push(`isle ${p.id} has land links`);
    for (const z of p.coast) {
      const sea = seaById.get(z);
      if (!sea) pr.push(`${p.id} coast names unknown sea ${z}`);
      else if (!sea.coast.includes(p.id)) pr.push(`${p.id} coast ${z} missing from the sea's coast list`);
    }
  }
  for (const z of map.seas) {
    for (const l of z.links) if (!seaById.get(l)?.links.includes(z.id)) pr.push(`sea link ${z.id} -> ${l} is one way`);
    for (const c of z.coast) if (!byId.get(c)?.coast.includes(z.id)) pr.push(`sea ${z.id} lists ${c} which does not list it back`);
  }
  check('Links and coasts are symmetric and point at real places', pr);
}

// ---------- geometry ----------
const area = (poly) => poly.reduce((s, [x1, y1], i) => { const [x2, y2] = poly[(i + 1) % poly.length]; return s + x1 * y2 - x2 * y1; }, 0) / 2;
function inside(pt, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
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
{
  const pr = [];
  for (const p of P) {
    if (!Array.isArray(p.poly) || p.poly.length < 3) { pr.push(`${p.id} has no polygon`); continue; }
    if (Math.abs(area(p.poly)) < 20) pr.push(`${p.id} polygon is tiny (${Math.abs(area(p.poly)).toFixed(1)})`);
    if (!simple(p.poly)) pr.push(`${p.id} polygon crosses itself`);
    if (!inside([p.label.x, p.label.y], p.poly)) pr.push(`${p.id} label is outside its polygon`);
    for (const [x, y] of p.poly) if (x < 0 || y < 0 || x > map.size.width || y > map.size.height) { pr.push(`${p.id} leaves the map`); break; }
  }
  // Labels of different provinces never fall inside each other (catches overlapping shapes).
  for (const p of P) for (const o of P) if (p !== o && inside([p.label.x, p.label.y], o.poly)) pr.push(`${p.id} label lies inside ${o.id}`);
  check('Polygons are simple, inside the map, and do not overlap at the labels', pr);
}

// ---------- graph helpers ----------
function bfs(start, next) {
  const d = new Map([[start, 0]]);
  const q = [start];
  while (q.length) {
    const cur = q.shift();
    for (const n of next(cur)) if (!d.has(n)) { d.set(n, d.get(cur) + 1); q.push(n); }
  }
  return d;
}
const land = (id) => byId.get(id).links;
const crown = (id) => ['gate', 'throne'].includes(byId.get(id).region);
const landOutsideCrown = (id) => byId.get(id).links.filter((l) => !crown(l));
// Passes are the template's two border provinces toward the marches (mountains in most realms, open land in some).
const isPass = (p) => p.region === 'homeland' && (p.template === 'pass-a' || p.template === 'pass-b');
const nearest = (d, pred) => Math.min(...[...d].filter(([id]) => pred(byId.get(id))).map(([, n]) => n));

// ---------- spec distances (15.1) ----------
const capitals = realms.map((r) => capitalOf(r.id));
const profile = realms.map((r, s) => {
  const cap = capitals[s];
  const d = bfs(cap.id, land);
  const dOut = bfs(cap.id, landOutsideCrown);
  const home = P.filter((p) => p.realm === r.id);
  const terrainRings = [1, 2, 3].map((k) => {
    const counts = {};
    for (const [id, n] of d) if (n > 0 && n <= k) { const t = crown(id) ? byId.get(id).region : byId.get(id).terrain; counts[t] = (counts[t] ?? 0) + 1; }
    return Object.keys(counts).sort().map((t) => `${t}:${counts[t]}`).join(' ');
  });
  return {
    realm: r.id,
    homeMax: Math.max(...home.map((p) => d.get(p.id))),
    passes: home.filter((p) => isPass(p)).map((p) => d.get(p.id)).sort().join(','),
    nearestMarch: nearest(d, (p) => p.region === 'march'),
    facingGate: d.get(P.find((p) => p.region === 'gate' && p.faces === r.id).id),
    throne: d.get('throne'),
    nearestCoast: nearest(d, (p) => p.coast.length > 0),
    nearestMarchVein: nearest(d, (p) => p.region === 'march' && p.terrain === 'rare'),
    capitals: realms.map((_, k) => d.get(capitals[(s + k) % N].id)).slice(1).join(','),
    capitalsOutsideCrown: realms.map((_, k) => dOut.get(capitals[(s + k) % N].id)).slice(1).join(','),
    terrainRings,
    d, dOut,
  };
});
{
  const pr = [];
  for (const f of profile) {
    if (f.homeMax > 2) pr.push(`${f.realm}: a homeland province is ${f.homeMax} hops from the capital (want at most 2)`);
    if (f.passes !== '2,2') pr.push(`${f.realm}: passes at ${f.passes} (want 2,2)`);
    if (f.nearestMarch !== 3) pr.push(`${f.realm}: nearest march ${f.nearestMarch} (want 3)`);
    if (f.facingGate !== 2) pr.push(`${f.realm}: facing gate ${f.facingGate} (want 2)`);
    if (f.throne !== 3) pr.push(`${f.realm}: Throne ${f.throne} (want 3)`);
    if (f.nearestCoast !== 2) pr.push(`${f.realm}: nearest coast ${f.nearestCoast} (want 2)`);
    const neighbour = f.capitalsOutsideCrown.split(',').map(Number);
    if (neighbour[0] !== 8 || neighbour[N - 2] !== 8) pr.push(`${f.realm}: neighbour capitals ${neighbour[0]} and ${neighbour[N - 2]} hops by land outside the Crown (want 8)`);
  }
  check('Spec distances: homeland within 2, passes 2, march 3, gate 2, Throne 3, coast 2, neighbour capital 8 by land', pr);
}

// ---------- fairness (15.2) ----------
const same = (key, label) => {
  const pr = [];
  const base = JSON.stringify(profile[0][key]);
  for (const f of profile) if (JSON.stringify(f[key]) !== base) pr.push(`${f.realm}: ${label} ${JSON.stringify(f[key])}, ${profile[0].realm} has ${base}`);
  return pr;
};
// Homelands are not identical on purpose (2026-12-12, the user's call): same topology and distances, different
// terrain and a different edge per realm. Fairness is the total: land value plus edge value within a tolerance.
const VR = JSON.parse(readFileSync(new URL('../data/war/rules/realms.json', import.meta.url), 'utf8'));
const ECON = JSON.parse(readFileSync(new URL('../data/war/rules/economy.json', import.meta.url), 'utf8'));
const VM = VR.valueModel;
const yv = (terrain) => {
  const vals = Object.entries(ECON.yields[terrain] ?? {}).map(([r, n]) => n * VM.weights[r]).sort((a, b) => b - a);
  return vals.length ? vals[0] + VM.spread * vals.slice(1).reduce((a, b) => a + b, 0) : 0;
};
const costValue = (c) => Object.entries(c ?? {}).reduce((t, [r, n]) => t + n * VM.weights[r], 0);
const seatValue = realms.map((r) => {
  const home = P.filter((p) => p.realm === r.id && !p.capital);
  const land = home.reduce((t, p) => t + p.slots * yv(p.terrain) + (p.defense ?? 0) * VM.defense, 0);
  const edge = VR.edges[r.id];
  let priced = 0;
  for (const [t, bonus] of Object.entries(edge?.effects?.terrainBonus ?? {})) priced += home.filter((p) => p.terrain === t).reduce((n, p) => n + p.slots, 0) * costValue(bonus) * VM.bonusUse;
  for (const [res, n] of Object.entries(edge?.effects?.workerBonus ?? {})) priced += home.filter((p) => (ECON.yields[p.terrain]?.[res] ?? 0) > 0).reduce((k, p) => k + p.slots, 0) * n * VM.weights[res] * VM.bonusUse;
  const edgeValue = priced + (edge?.value ?? 0);
  const counts = {};
  for (const p of home) counts[p.terrain] = (counts[p.terrain] ?? 0) + 1;
  return { realm: r.id, landscape: r.landscape ?? '', edge: edge?.name ?? '', land, edgeValue, total: land + edgeValue, counts };
});
const meanValue = seatValue.reduce((t, v) => t + v.total, 0) / N;
{
  const pr = [];
  if (Object.keys(VR.edges).length !== N || realms.some((r) => !VR.edges[r.id])) pr.push('every realm needs exactly one edge in data/war/rules/realms.json');
  for (const v of seatValue) {
    const off = (v.total - meanValue) / meanValue;
    if (Math.abs(off) > VM.tolerance) pr.push(`${v.realm}: total value ${v.total.toFixed(1)} is ${(off * 100).toFixed(1)} percent from the mean ${meanValue.toFixed(1)} (limit ${VM.tolerance * 100})`);
  }
  check(`Every seat: land value plus edge value within ${VM.tolerance * 100} percent of the mean`, pr);
}
{
  // Different on purpose, but never missing what an age needs: food, wood, stone and metal at home, and oil within reach.
  const pr = [];
  const homes = realms.map((r) => P.filter((p) => p.realm === r.id));
  const sigs = new Set(homes.map((h) => h.map((p) => p.terrain).join(',')));
  if (sigs.size !== N) pr.push(`only ${sigs.size} distinct homelands, want ${N}`);
  realms.forEach((r, s) => {
    const h = homes[s];
    const gives = (res) => h.some((p) => !p.capital && (ECON.yields[p.terrain]?.[res] ?? 0) > 0);
    for (const res of ['food', 'wood', 'stone', 'metal', 'oil']) if (!gives(res)) pr.push(`${r.id}: no home province yields ${res}`);
    const ring = profile[s].d;
    const food1 = h.filter((p) => ring.get(p.id) === 1 && (ECON.yields[p.terrain]?.food ?? 0) >= 3).length;
    if (food1 < 2) pr.push(`${r.id}: only ${food1} rich food provinces next to the capital (want 2 or more)`);
    if (!h.some((p) => p.coast.length)) pr.push(`${r.id}: no coast`);
  });
  check('Every homeland is different, and each still has food, wood, stone, metal, oil, a coast and 2 rich food fields by the capital', pr);
}
check('Every seat: same hops to every other capital (by seat offset), facing gate, Throne, nearest coast, nearest march rare vein', [
  ...same('capitals', 'capital distances'), ...same('capitalsOutsideCrown', 'capital distances outside the Crown'),
  ...same('facingGate', 'gate'), ...same('throne', 'Throne'), ...same('nearestCoast', 'coast'), ...same('nearestMarchVein', 'march vein'),
]);
{
  // Decision (P1, 2026-12-12): the spec asks for capitals more than 6 hops apart and for the Throne 3 hops from every
  // capital, which cannot both hold (capital, gate road, gate, Throne, gate, gate road, capital is 6). The Crown is a
  // garrisoned neutral stronghold, so the spacing rule is checked on land outside the Crown; the route through the
  // Crown is reported and must be the same length for every pair of neighbours.
  const pr = [];
  let minAll = Infinity;
  for (const f of profile) for (const c of capitals) {
    if (c.realm === f.realm) continue;
    const n = f.dOut.get(c.id);
    if (!(n > 6)) pr.push(`${f.realm} to ${c.realm}: ${n} hops outside the Crown (want 7 or more)`);
    minAll = Math.min(minAll, f.d.get(c.id));
  }
  passed.push(`(info) shortest capital-to-capital route through the Crown: ${minAll} hops, identical for every seat`);
  check('No two capitals within 6 hops of each other by land outside the Crown', pr);
}
{
  const pr = [];
  const homeOf = (p) => (p.region === 'homeland' ? p.realm : null);
  for (const p of P) {
    const touching = new Set(p.links.map((l) => byId.get(l)).filter((o) => homeOf(o) && !isPass(o)).map(homeOf));
    if (touching.size > 1) pr.push(`${p.id} touches the inner land of ${[...touching].join(' and ')}`);
    // Stricter: a homeland's non-pass provinces only border their own homeland and their own Crown gate.
    if (p.region === 'homeland' && !isPass(p)) {
      for (const l of p.links) {
        const o = byId.get(l);
        if (o.realm !== p.realm && !(o.region === 'gate' && o.faces === p.realm)) pr.push(`${p.id} borders ${o.id} outside its homeland`);
      }
    }
    if (isPass(p)) {
      const outside = p.links.map((l) => byId.get(l)).filter((o) => o.realm !== p.realm);
      if (outside.length !== 1 || outside[0].region !== 'march') pr.push(`${p.id} should open onto exactly one march`);
    }
  }
  check('No province touches two homelands\' inner land; homelands open only through their passes and their gate road', pr);
}
{
  const pr = [];
  const allLand = P.filter((p) => p.region !== 'isle');
  for (const f of profile) {
    const missing = allLand.filter((p) => !f.d.has(p.id));
    if (missing.length) pr.push(`${f.realm}: cannot reach ${missing.map((p) => p.id).join(', ')} by land`);
    // By sea: capital -> nearest coast -> any sea zone chain -> isle.
    const seaReach = bfs(`sea:${P.find((p) => p.realm === f.realm && p.coast.length).coast[0]}`, (node) => {
      const z = seaById.get(node.slice(4));
      return [...z.links.map((l) => `sea:${l}`)];
    });
    for (const isle of P.filter((p) => p.region === 'isle')) {
      if (!isle.coast.some((z) => seaReach.has(`sea:${z}`))) pr.push(`${f.realm}: cannot reach ${isle.id} by sea`);
    }
  }
  check('Every land province is reachable by land from every capital; every isle by sea', pr);
}
{
  const pr = [];
  for (const [s, z] of map.seas.entries()) {
    const realm = seatRealm(s);
    const coast = z.coast.map((id) => byId.get(id));
    const home = coast.filter((p) => p.realm === realm && p.region === 'homeland');
    const marches = coast.filter((p) => p.region === 'march');
    const isles = coast.filter((p) => p.region === 'isle');
    const want = [seaById.has(z.links[0]) && map.seas[(s + N - 1) % N].id, map.seas[(s + 1) % N].id].sort();
    if (home.length !== 2 || coast.some((p) => p.region === 'homeland' && p.realm !== realm)) pr.push(`${z.id}: homeland coast ${home.map((p) => p.id)}`);
    if (marches.length !== 2) pr.push(`${z.id}: touches ${marches.length} march coasts (want 2)`);
    if (isles.length !== 1 || isles[0].id !== z.isle) pr.push(`${z.id}: isles ${isles.map((p) => p.id)}`);
    if (JSON.stringify([...z.links].sort()) !== JSON.stringify(want)) pr.push(`${z.id}: links ${z.links} (want ${want})`);
  }
  check('Each sea zone touches its realm\'s 2 coasts, 2 march coasts, its isle and the 2 neighbouring zones', pr);
}
{
  const pr = [];
  const vs = map.variantSlots;
  if (JSON.stringify(map.homelands) !== JSON.stringify(realms.map((r) => r.id))) pr.push('homelands are not the realms in seat order');
  const want = { riverPlains: 'plains', gameForest: 'forest', richOre: 'hills' };
  for (const key of ['riverPlains', 'gameForest', 'richOre', 'dens']) {
    const dists = realms.map((r, s) => (vs[r.id]?.[key] ?? []).map((id) => {
      const p = byId.get(id);
      if (!p || p.realm !== r.id) pr.push(`${r.id} ${key}: ${id} is not in the realm`);
      else if (want[key] && p.terrain !== want[key]) pr.push(`${r.id} ${key}: ${id} is ${p.terrain}, want ${want[key]}`);
      else if (key === 'dens' && p.capital) pr.push(`${r.id} dens: the capital cannot hold a den`);
      return profile[s].d.get(id);
    }).join(','));
    // Dens use the same template slots in every realm; terrain bonuses follow each realm's own terrain.
    if (key === 'dens' && new Set(dists).size !== 1) pr.push(`${key}: hop distances differ by seat (${[...new Set(dists)].join(' / ')})`);
    if (key !== 'dens') realms.forEach((r) => { if (!(vs[r.id]?.[key] ?? []).length && key !== 'richOre') pr.push(`${r.id} has no ${key} candidate`); });
  }
  if (map.gaps.length !== N) pr.push(`${map.gaps.length} gaps, want ${N}`);
  map.gaps.forEach((g, s) => {
    const ms = g.map((id) => byId.get(id));
    if (ms.length !== 3 || ms.some((p) => !p || p.region !== 'march')) pr.push(`gap ${s} is not 3 march provinces`);
  });
  const gapDists = map.gaps.map((g, s) => g.map((id) => profile[s].d.get(id)).join(','));
  if (new Set(gapDists).size !== 1) pr.push('march hop distances differ by gap');
  check('Homelands and gaps in seat order; dens and march gaps at the same hops in every realm; bonus slots on the right terrain', pr);
}

// ---------- report ----------
const f0 = profile[0];
console.log(`war map check: ${P.length} land provinces, ${map.seas.length} sea zones, ${N} realms`);
console.log(`  per seat: homeland within ${f0.homeMax}, passes ${f0.passes}, march ${f0.nearestMarch}, gate ${f0.facingGate}, Throne ${f0.throne}, coast ${f0.nearestCoast}, march vein ${f0.nearestMarchVein}`);
console.log(`  capitals by seat offset 1..9 (land): ${f0.capitals}`);
console.log(`  capitals by seat offset 1..9 (land outside the Crown): ${f0.capitalsOutsideCrown}`);
console.log(`  seat values (mean ${meanValue.toFixed(1)}, tolerance ${VM.tolerance * 100} percent):`);
for (const v of seatValue) {
  const c = Object.keys(v.counts).sort().map((t) => `${t} ${v.counts[t]}`).join(', ');
  console.log(`    ${v.realm.padEnd(11)} ${v.landscape.padEnd(14)} land ${v.land.toFixed(1).padStart(5)} + ${v.edge.padEnd(13)} ${v.edgeValue.toFixed(1).padStart(4)} = ${v.total.toFixed(1).padStart(5)} (${((v.total - meanValue) / meanValue * 100 >= 0 ? '+' : '')}${((v.total - meanValue) / meanValue * 100).toFixed(1)}%)  ${c}`);
}
for (const p of passed) console.log(`  PASS ${p}`);
for (const f of failures) console.log(`  FAIL ${f}`);
if (failures.length) {
  console.error(`war map check: ${failures.length} failed`);
  process.exit(1);
}
console.log('war map check: all passed');
