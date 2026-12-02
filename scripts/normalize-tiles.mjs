// Converts city tiles in assets/cities/*.webp to the house standard, in place:
// 512x512, edge to edge, no baked-in frame (the UI draws the rounded frame with CSS).
// Run: npm run tiles   (safe to re-run: converted files carry a marker and are skipped)
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';

const DIR = 'assets/cities';
const SIZE = 512;
const MARK = 'world-monopoly-tile-v1';

// Frame removal for the 512px tiles that shipped with a rounded card baked in:
// [left, top, side] of a square, in source pixels, that sits inside the frame/bevel/shadow.
const CROPS = {
  chicago: [52, 52, 395],
  houston: [20, 24, 470],
  'los-angeles': [52, 52, 408],
  miami: [52, 56, 402],
  'new-york': [16, 16, 450],
  'san-francisco': [24, 24, 464],
  seattle: [50, 52, 410],
  'washington-dc': [112, 112, 288],
};
// Small tiles (about 210x220, already edge to edge): trim the scan border, then fit to a square.
const TRIM = 3;

const out = (img) => img.webp({ quality: 92, effort: 6 }).withMetadata({ exif: { IFD0: { ImageDescription: MARK } } });

for (const file of readdirSync(DIR).filter((f) => f.endsWith('.webp')).sort()) {
  const path = `${DIR}/${file}`;
  const slug = file.replace(/\.webp$/, '');
  const buf = readFileSync(path);
  const meta = await sharp(buf).metadata();
  if (meta.exif?.toString('latin1').includes(MARK)) { console.log(`skip   ${file} (already normalized)`); continue; }

  let img;
  if (CROPS[slug]) {
    const [left, top, side] = CROPS[slug];
    img = sharp(buf).removeAlpha().extract({ left, top, width: side, height: side }).resize(SIZE, SIZE, { kernel: 'lanczos3' });
  } else if (meta.width < SIZE && meta.height < SIZE) {
    const w = meta.width - TRIM * 2, h = meta.height - TRIM * 2;
    const trimmed = await sharp(buf).removeAlpha().extract({ left: TRIM, top: TRIM, width: w, height: h }).toBuffer();
    // Scale the longer side to 512, then fill the short side by repeating the tile's own edge pixels.
    const scale = SIZE / Math.max(w, h);
    const rw = Math.min(SIZE, Math.round(w * scale)), rh = Math.min(SIZE, Math.round(h * scale));
    const scaled = await sharp(trimmed).resize(rw, rh, { kernel: 'lanczos3' }).toBuffer();
    const padX = SIZE - rw, padY = SIZE - rh;
    img = sharp(scaled).extend({
      left: padX >> 1, right: padX - (padX >> 1), top: padY >> 1, bottom: padY - (padY >> 1), extendWith: 'copy',
    });
  } else {
    console.warn(`warn   ${file}: ${meta.width}x${meta.height} has no crop rule and is not a small tile; left alone`);
    continue;
  }
  writeFileSync(path, await out(img).toBuffer());
  console.log(`wrote  ${file}`);
}
