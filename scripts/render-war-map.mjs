// Renders data/war/map.json to a PNG for review (needs Playwright with a Chromium; not part of npm test).
// Run: node scripts/render-war-map.mjs [out.png] [--svg out.svg]
// Default output: /mnt/project-files/design/map-preview.png when that folder exists, else war-map-preview.png.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const read = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'));
const map = read('data/war/map.json');
const { realms } = read('data/war/realms.json');
const realmById = new Map(realms.map((r) => [r.id, r]));
const args = process.argv.slice(2);
const svgArg = args.indexOf('--svg');
const svgOut = svgArg >= 0 ? args.splice(svgArg, 2)[1] : null;
const out = args[0] ?? (existsSync('/mnt/project-files/design') ? '/mnt/project-files/design/map-preview.png' : 'war-map-preview.png');

const terrainColor = {
  capital: '#e9dcae', plains: '#d9cf8a', forest: '#7fa267', hills: '#b59c73', mountain: '#a39a8c', coast: '#e3d6a4',
  oil: '#6f6857', rare: '#a68fc2', isle: '#d8c98f', throne: '#f2cf5b',
};
const icon = { capital: '\u{1F3F0}', plains: '\u{1F33E}', forest: '\u{1F332}', hills: '⛰️', mountain: '⛰️', coast: '⚓', oil: '\u{1F6E2}️', rare: '\u{1F48E}', isle: '\u{1F334}', throne: '\u{1F451}' };
const mix = (a, b, t) => {
  const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;
};
const pts = (poly) => poly.map((p) => p.join(',')).join(' ');
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const { width: W, height: H } = map.size;
const SCALE = 3;

const parts = [];
parts.push(`<defs>
  <radialGradient id="sea" cx="50%" cy="50%" r="50%"><stop offset="60%" stop-color="#2d6b8f"/><stop offset="100%" stop-color="#173f5c"/></radialGradient>
  <radialGradient id="lake" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#7fb8d6"/><stop offset="100%" stop-color="#4f8db3"/></radialGradient>
  <pattern id="ridge" width="6" height="6" patternUnits="userSpaceOnUse"><rect width="6" height="6" fill="#6f6152"/><path d="M0 6 L3 1.5 L6 6" fill="#857563" stroke="#5a4e42" stroke-width="0.4"/></pattern>
  <filter id="shadow" x="-5%" y="-5%" width="110%" height="110%"><feDropShadow dx="0" dy="0" stdDeviation="1.6" flood-color="#0b2233" flood-opacity="0.7"/></filter>
</defs>`);
parts.push(`<rect width="${W}" height="${H}" fill="#0f2d44"/>`);
parts.push(`<circle cx="${W / 2}" cy="${H / 2}" r="${W / 2}" fill="url(#sea)"/>`);
for (const z of map.seas) parts.push(`<polygon points="${pts(z.poly)}" fill="none" stroke="#9cc6df" stroke-opacity="0.35" stroke-width="0.6" stroke-dasharray="3 2"/>`);
// Land mass with shadow, then cells.
parts.push(`<g filter="url(#shadow)">`);
for (const d of map.decor) parts.push(`<polygon points="${pts(d.poly)}" fill="${d.kind === 'lake' ? '#5b98be' : 'url(#ridge)'}" stroke="${d.kind === 'lake' ? '#5b98be' : '#6f6152'}" stroke-width="0.6"/>`);
for (const p of map.provinces) {
  const realm = p.realm ? realmById.get(p.realm) : null;
  const base = terrainColor[p.terrain] ?? '#ccc';
  const fill = realm ? mix(base, realm.color, 0.28) : p.region === 'march' ? mix(base, '#8a7f6a', 0.25) : base;
  parts.push(`<polygon points="${pts(p.poly)}" fill="${fill}" stroke="${realm ? mix(realm.color, '#000000', 0.35) : '#4b4436'}" stroke-width="${realm ? 0.7 : 0.6}" stroke-linejoin="round"/>`);
}
parts.push(`</g>`);
// Causeways.
for (const r of map.roads) {
  const [a, b] = r.path;
  parts.push(`<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="#4a3b28" stroke-width="3.4" stroke-linecap="round"/>`);
  parts.push(`<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="#d8c08a" stroke-width="2" stroke-linecap="round" stroke-dasharray="2 1.2"/>`);
}
// Realm outlines: thick border around each homeland (edges not shared with the same realm).
for (const p of map.provinces) {
  if (p.capital) {
    const realm = realmById.get(p.realm);
    parts.push(`<circle cx="${p.label.x}" cy="${p.label.y - 1}" r="5.2" fill="${realm.color}" stroke="#fff6dc" stroke-width="0.9"/>`);
    parts.push(`<text x="${p.label.x}" y="${p.label.y + 0.9}" font-size="6" font-weight="700" fill="#fff6dc" text-anchor="middle" font-family="Georgia, serif">${realm.emblem}</text>`);
    parts.push(`<text x="${p.label.x}" y="${p.label.y + 8.6}" font-size="3.6" font-weight="700" fill="#2a1f12" text-anchor="middle" font-family="Georgia, serif">${esc(p.name)}</text>`);
    continue;
  }
  const big = p.region === 'throne' ? 2.6 : p.region === 'gate' ? 1.6 : 1;
  parts.push(`<text x="${p.label.x}" y="${p.label.y - 0.6 * big}" font-size="${4.2 * big}" text-anchor="middle" font-family="Noto Color Emoji">${icon[p.terrain] ?? ''}</text>`);
  parts.push(`<text x="${p.label.x}" y="${p.label.y + 3.2 * big}" font-size="${2.3 * Math.min(big, 1.6)}" fill="#2a1f12" text-anchor="middle" font-family="Georgia, serif">${esc(p.name)}</text>`);
}
for (const z of map.seas) parts.push(`<text x="${z.label.x}" y="${z.label.y}" font-size="3.6" font-style="italic" fill="#cfe5f2" fill-opacity="0.85" text-anchor="middle" font-family="Georgia, serif">${esc(z.name)}</text>`);
const legend = [['capital', 'Capital'], ['plains', 'Plains (food)'], ['forest', 'Forest (wood)'], ['hills', 'Hills, mountain passes (stone, metal)'], ['coast', 'Coast (food, gold)'], ['oil', 'Oil field'], ['rare', 'Rare vein'], ['isle', 'Isle (sea only)'], ['throne', 'The Crown (Throne)']];
legend.forEach(([t, text], k) => {
  const y = H - 6 - (legend.length - 1 - k) * 6.2;
  parts.push(`<rect x="6" y="${y - 4.2}" width="5.4" height="5.4" rx="1" fill="${terrainColor[t]}" stroke="#2a1f12" stroke-width="0.3"/>`);
  parts.push(`<text x="8.7" y="${y - 0.3}" font-size="3.6" text-anchor="middle" font-family="Noto Color Emoji">${t === 'capital' ? '' : icon[t]}</text>`);
  parts.push(`<text x="14" y="${y}" font-size="3.4" fill="#e8dcc0" font-family="Georgia, serif">${text}</text>`);
});
parts.push(`<text x="${W - 6}" y="${H - 12}" font-size="3.2" fill="#e8dcc0" text-anchor="end" font-family="Georgia, serif">Causeways cross the Crown Lake from each realm to its gate.</text>`);
parts.push(`<text x="${W - 6}" y="${H - 6}" font-size="3.2" fill="#e8dcc0" text-anchor="end" font-family="Georgia, serif">Ridges and lake are impassable. Dashed lines split the sea zones.</text>`);
parts.push(`<text x="${W / 2}" y="14" font-size="9" fill="#f2e6c4" text-anchor="middle" font-family="Georgia, serif" letter-spacing="2">THE CROWN OF TEN</text>`);
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W * SCALE}" height="${H * SCALE}">\n${parts.join('\n')}\n</svg>`;
if (svgOut) writeFileSync(svgOut, svg);

const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require('playwright'));
} catch {
  ({ chromium } = await import('playwright-core'));
}
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const page = await browser.newPage({ viewport: { width: Math.ceil(W * SCALE), height: Math.ceil(H * SCALE) }, deviceScaleFactor: 2 });
await page.setContent(`<html><body style="margin:0;background:#0f2d44">${svg}</body></html>`);
await page.screenshot({ path: out });
await browser.close();
console.log(`war map preview: ${out}`);
