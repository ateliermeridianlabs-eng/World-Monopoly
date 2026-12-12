// Takeover backups without leaking the game to any single guest: the host splits the full room into two
// XOR halves (a random pad and room XOR pad) and gives each half to a different guest. Either half alone is
// uniform noise; a guest taking over after the host is lost asks the room for both halves and joins them.
// Two independent pairs are sent when enough guests are connected, so one holder leaving does not lose the backup.

import { clientIdFromKey } from '../../net/protocol';
import type { BackupPart } from './protocol';

const enc = new TextEncoder();
const dec = new TextDecoder();

function toB64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromB64(b64: string): Uint8Array | null {
  try {
    const s = atob(b64);
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

function randomBytes(n: number): Uint8Array {
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i += 65536) crypto.getRandomValues(out.subarray(i, Math.min(n, i + 65536)));
  return out;
}

/** Short checksum of the plaintext (reuses the client-id hash), so a wrong pairing is detected. */
const checksum = (text: string) => clientIdFromKey(text);

/** Splits `json` into two halves for holder pair `pair`. */
export function splitBackup(json: string, meta: { hostEpoch: number; hostId: string; rev: number }, pair: number): [BackupPart, BackupPart] {
  const plain = enc.encode(json);
  const pad = randomBytes(plain.length);
  const other = new Uint8Array(plain.length);
  for (let i = 0; i < plain.length; i++) other[i] = plain[i] ^ pad[i];
  const sum = checksum(json);
  const base = { ...meta, pair, sum };
  return [
    { ...base, part: 0, data: toB64(pad) },
    { ...base, part: 1, data: toB64(other) },
  ];
}

/** Joins two halves of the same split; null if they do not belong together or the checksum fails. */
export function joinBackup(a: BackupPart, b: BackupPart): string | null {
  if (a.part === b.part || a.pair !== b.pair || a.rev !== b.rev || a.hostEpoch !== b.hostEpoch || a.hostId !== b.hostId || a.sum !== b.sum) return null;
  const x = fromB64(a.data);
  const y = fromB64(b.data);
  if (!x || !y || x.length !== y.length) return null;
  const out = new Uint8Array(x.length);
  for (let i = 0; i < x.length; i++) out[i] = x[i] ^ y[i];
  try {
    const json = dec.decode(out);
    return checksum(json) === a.sum ? json : null;
  } catch {
    return null;
  }
}

/** Finds the newest complete pair among the parts collected and joins it. */
export function joinBest(parts: BackupPart[]): string | null {
  const sorted = [...parts].sort((p, q) => q.hostEpoch - p.hostEpoch || q.rev - p.rev);
  for (const a of sorted) {
    for (const b of sorted) {
      if (a !== b && a.part === 0 && b.part === 1) {
        const json = joinBackup(a, b);
        if (json) return json;
      }
    }
  }
  return null;
}
