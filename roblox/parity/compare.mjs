// Compares the outputs of scripts/parity-dump.ts and roblox/parity/harness.luau game by game.
// Usage: node roblox/parity/compare.mjs <ts.out> <luau.out>
import { readFileSync } from 'node:fs';

const split = (file) => {
  const games = new Map();
  let cur = null;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (line.startsWith('GAME ')) {
      cur = [];
      games.set(line.split(' ')[1], cur);
    }
    if (cur && line !== '') cur.push(line);
  }
  return games;
};

const [tsFile, luauFile] = process.argv.slice(2);
const ts = split(tsFile);
const lu = split(luauFile);
let matched = 0;
let steps = 0;
const failures = [];
for (const [seed, a] of ts) {
  const b = lu.get(seed);
  if (!b) {
    failures.push(`seed ${seed}: missing from Luau output`);
    continue;
  }
  const n = Math.max(a.length, b.length);
  let diff = -1;
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) { diff = i; break; }
  if (diff === -1) {
    matched++;
    steps += a.filter((l) => /^S\d+ /.test(l)).length;
  } else {
    failures.push(`seed ${seed}: first difference at line ${diff + 1}\n  ts:   ${a[diff] ?? '<end>'}\n  luau: ${b[diff] ?? '<end>'}`);
  }
}
for (const seed of lu.keys()) if (!ts.has(seed)) failures.push(`seed ${seed}: missing from TS output`);

console.log(`Parity: ${matched}/${ts.size} games identical (${steps} per-step state digests compared, plus trades/flights/sales, final results and final 200-line logs).`);
for (const f of failures.slice(0, 10)) console.log(f);
if (failures.length > 10) console.log(`... and ${failures.length - 10} more`);
process.exit(failures.length || ts.size === 0 ? 1 : 0);
