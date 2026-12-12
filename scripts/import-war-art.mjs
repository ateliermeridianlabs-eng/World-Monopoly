// Imports the Nano Banana war art (docs/war/art-prompts.md) into assets/war/ as compressed WebP.
// Usage: node scripts/import-war-art.mjs <folder with units/ buildings/ resources/ emblems/ screens/>
// Nano Banana draws a fake checkerboard instead of real transparency, so icons get their background
// removed: flood fill from the image edge through the checkerboard colors, stopping at the dark outline.
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';

const SRC = process.argv[2];
if (!SRC) throw new Error('usage: node scripts/import-war-art.mjs <war-art folder>');
const OUT = new URL('../assets/war/', import.meta.url).pathname;

// Output id (file name the UI looks for in src/war/art-manifest.json) -> source PNG name from docs/war/art-prompts.md.
// v3 (World Civilizations) ids match src/war/ui/art.ts. Prompts 53 to 98 are the v3 additions.
const ICONS = {
  units: {
    chief: 'chief', scout: 'scout', survivors: 'survivors', wolves: 'wolves', 'tribe-warrior': 'tribe-warrior', 'rebel-band': 'rebel-band',
    clubman: 'clubman', raft: 'raft', spearman: 'spearman', archer: 'archer', galley: 'galley',
    swordsman: 'swordsman', cavalry: 'cavalry', catapult: 'catapult', frigate: 'frigate',
    infantry: 'infantry', artillery: 'artillery', tank: 'tank', fighter: 'fighter-jet', bomber: 'bomber', transport: 'transport-ship', destroyer: 'destroyer', submarine: 'submarine', carrier: 'aircraft-carrier' },
  buildings: {
    campfire: 'campfire', hut: 'hut', house: 'house', 'town-hall': 'town-center', farm: 'farm', 'lumber-camp': 'lumber-camp', quarry: 'quarry',
    storehouse: 'storehouse', palisade: 'palisade', walls: 'stone-walls', stable: 'stable', dock: 'dock',
    barracks: 'barracks', market: 'market', library: 'library', workshop: 'workshop',
    factory: 'factory', airbase: 'airbase', shipyard: 'shipyard', lab: 'research-lab', 'oil-well': 'oil-well', 'gas-field': 'gas-field', mine: 'mine', 'rare-earth-mine': 'rare-earth-mine',
    'wolf-den': 'wolf-den', 'tribe-camp': 'tribe-camp', 'crown-gate': 'crown-gate', 'crown-gate-oil': 'crown-gate-oil', 'crown-gate-rare': 'crown-gate-rare', throne: 'throne', isle: 'isle' },
  landmarks: {
    'granary-mound': 'granary-mound', 'war-totem': 'war-totem', 'great-forge': 'great-forge', 'merchant-hall': 'merchant-hall',
    'royal-academy': 'royal-academy', arsenal: 'arsenal', 'grand-parliament': 'grand-parliament', 'strategic-command': 'strategic-command' },
  resources: { food: 'food', wood: 'wood', stone: 'stone', population: 'population', money: 'money', oil: 'oil', gas: 'natural-gas', metals: 'metals', 'rare-earths': 'rare-earths', research: 'research-points',
    'season-spring': 'season-spring', 'season-summer': 'season-summer', 'season-autumn': 'season-autumn', 'season-winter': 'season-winter' },
  emblems: {
    ashvale: 'ashvale', brightmoor: 'brightmoor', cindral: 'cindral', duskmere: 'duskmere', embersky: 'embersky',
    frosthold: 'frosthold', greywater: 'greywater', hollowpine: 'hollowpine', ironreach: 'ironreach', jadecliff: 'jadecliff' },
};
// Full images (no background removal): id -> [folder/source name, width].
const SCREENS = {
  title: ['screens/title-screen', 1600], victory: ['screens/victory-banner', 1600], defeat: ['screens/defeat-banner', 1600], ocean: ['screens/world-map', 1440],
  'title-v3': ['screens/title-v3', 1920], 'map-parchment': ['screens/map-parchment', 2340], 'outer-sea': ['screens/outer-sea', 2340],
  'winter-overlay': ['overlays/winter', 2340], 'fog-tile': ['overlays/fog', 1024],
};

async function cutout(file, out, size) {
  const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: W, height: H } = info;
  const px = (i) => [data[i * 3], data[i * 3 + 1], data[i * 3 + 2]];
  const grey = ([r, g, b]) => Math.max(r, g, b) - Math.min(r, g, b) < 30;
  // Background palette: the common greyish colors along the border (the two checker tones).
  const counts = new Map();
  const border = [];
  for (let x = 0; x < W; x++) border.push(x, (H - 1) * W + x);
  for (let y = 0; y < H; y++) border.push(y * W, y * W + W - 1);
  for (const i of border) {
    const c = px(i);
    if (!grey(c)) continue;
    const key = c.map((v) => v >> 3).join(',');
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const palette = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 10).filter(([, n]) => n > border.length * 0.01).map(([k]) => k.split(',').map((v) => (Number(v) << 3) + 4));
  const isBg = (i) => {
    const c = px(i);
    return grey(c) && palette.some((p) => Math.abs(p[0] - c[0]) + Math.abs(p[1] - c[1]) + Math.abs(p[2] - c[2]) < 60);
  };
  const alpha = new Uint8Array(W * H).fill(255);
  const stack = [...border];
  while (stack.length) {
    const i = stack.pop();
    if (alpha[i] === 0 || !isBg(i)) continue;
    alpha[i] = 0;
    const x = i % W;
    if (x > 0) stack.push(i - 1);
    if (x < W - 1) stack.push(i + 1);
    if (i >= W) stack.push(i - W);
    if (i < W * (H - 1)) stack.push(i + W);
  }
  // Clean up: an opening (erode then dilate) removes the thin seams between checker squares,
  // then only sizeable pieces of the subject are kept, which drops stray checker squares.
  const morph = (src, r, keepIf) => {
    const tmp = new Uint8Array(W * H), out = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let hit = 0;
      for (let k = -r; k <= r; k++) { const xx = x + k; if (xx >= 0 && xx < W && src[y * W + xx]) hit++; }
      tmp[y * W + x] = keepIf(hit, 2 * r + 1) ? 1 : 0;
    }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let hit = 0;
      for (let k = -r; k <= r; k++) { const yy = y + k; if (yy >= 0 && yy < H && tmp[yy * W + x]) hit++; }
      out[y * W + x] = keepIf(hit, 2 * r + 1) ? 1 : 0;
    }
    return out;
  };
  let mask = alpha.map((a) => (a ? 1 : 0));
  mask = morph(mask, 3, (hit, n) => hit === n); // erode
  mask = morph(mask, 3, (hit) => hit > 0); // dilate
  for (let i = 0; i < W * H; i++) mask[i] = mask[i] && alpha[i] ? 1 : 0;
  const comp = new Int32Array(W * H).fill(-1);
  const sizes = [];
  for (let i = 0; i < W * H; i++) {
    if (!mask[i] || comp[i] >= 0) continue;
    const id = sizes.length;
    let n = 0;
    const st = [i];
    comp[i] = id;
    while (st.length) {
      const j = st.pop();
      n++;
      const x = j % W;
      for (const k of [x > 0 ? j - 1 : -1, x < W - 1 ? j + 1 : -1, j - W, j + W]) {
        if (k >= 0 && k < W * H && mask[k] && comp[k] < 0) { comp[k] = id; st.push(k); }
      }
    }
    sizes.push(n);
  }
  const biggest = Math.max(0, ...sizes);
  for (let i = 0; i < W * H; i++) alpha[i] = mask[i] && sizes[comp[i]] >= biggest * 0.02 ? 255 : 0;
  const rgba = Buffer.alloc(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    const edge = alpha[i] && ((i % W && !alpha[i - 1]) || (i % W < W - 1 && !alpha[i + 1]) || (i >= W && !alpha[i - W]) || (i < W * (H - 1) && !alpha[i + W]));
    rgba.set([data[i * 3], data[i * 3 + 1], data[i * 3 + 2], edge ? 150 : alpha[i]], i * 4);
  }
  const trimmed = await sharp(rgba, { raw: { width: W, height: H, channels: 4 } }).trim({ threshold: 1 }).png().toBuffer();
  const pad = Math.round(size / 32);
  const clear = { r: 0, g: 0, b: 0, alpha: 0 };
  await sharp(trimmed).resize(size - 2 * pad, size - 2 * pad, { fit: 'contain', background: clear })
    .extend({ top: pad, bottom: pad, left: pad, right: pad, background: clear })
    .webp({ quality: 82, alphaQuality: 90 }).toFile(out);
}

// Missing source files are skipped, so a partial set can be imported as the art arrives.
const missing = [];
for (const [dir, map] of Object.entries(ICONS)) {
  mkdirSync(`${OUT}${dir}`, { recursive: true });
  const size = dir === 'units' || dir === 'buildings' || dir === 'landmarks' ? 384 : 256;
  for (const [id, name] of Object.entries(map)) {
    const file = `${SRC}/${dir}/${name}.png`;
    if (!existsSync(file)) { missing.push(`${dir}/${name}.png`); continue; }
    await cutout(file, `${OUT}${dir}/${id}.webp`, size);
  }
}
mkdirSync(`${OUT}screens`, { recursive: true });
for (const [id, [name, w]] of Object.entries(SCREENS)) {
  const file = `${SRC}/${name}.png`;
  if (!existsSync(file)) { missing.push(`${name}.png`); continue; }
  await sharp(file).resize(w).webp({ quality: id.endsWith('overlay') || id === 'fog-tile' ? 80 : 72, alphaQuality: 90 }).toFile(`${OUT}screens/${id}.webp`);
}
// The UI reads this list to decide between art and an emoji placeholder.
const manifest = {};
for (const dir of [...Object.keys(ICONS), 'screens']) {
  manifest[dir] = existsSync(`${OUT}${dir}`) ? readdirSync(`${OUT}${dir}`).filter((f) => f.endsWith('.webp')).map((f) => f.slice(0, -5)).sort() : [];
}
writeFileSync(new URL('../src/war/art-manifest.json', import.meta.url), JSON.stringify(manifest, null, 2) + '\n');
console.log('war art imported into assets/war/');
if (missing.length) console.log(`not found (still placeholders): ${missing.join(', ')}`);
