// Small DOM helpers for the war UI (no framework: plain strings and event delegation).

export const esc = (v: unknown): string =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export const $ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document): T | null => root.querySelector<T>(sel);

export const plural = (n: number, word: string, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;

/** Signed number for incomes: +3, -2, 0. */
export const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);

export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
