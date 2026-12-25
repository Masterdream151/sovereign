import data from '../data/eco.json';
import { NOTES, VOLUME_NOTES, CHECKERS_OPENINGS } from '../data/notes';
import type { GameKind, Ply } from '../rules/types';

export interface OpeningHit { eco: string; name: string; note: string; moves: string; ply: number }

const cyrb = (s: string) => {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
};
const D = data as unknown as { names: string[]; lines: [string, number, string][]; keys: string[]; book: string[] };
const byKey = new Map(D.keys.map((k, i) => [k, i]));
const book = new Set(D.book);
const keyOf = (fen: string) => cyrb(fen.split(' ').slice(0, 4).join(' '));

// "*" keys name a system reached from many move orders, so they outrank the family note
const noteKeys = Object.keys(NOTES).sort((a, b) => Number(b[0] === '*') - Number(a[0] === '*') || b.length - a.length);
export function noteFor(name: string, eco: string): string {
  for (const k of noteKeys) if (k[0] === '*' ? name.includes(k.slice(1)) : name.startsWith(k)) return NOTES[k];
  return VOLUME_NOTES[eco[0]] ?? '';
}

export const inBook = (fen: string) => { const k = keyOf(fen); return byKey.has(k) || book.has(k); };

/** Position-based, so transpositions are recognised. Searches back from `at` for the deepest named position. */
export function detectChess(fens: string[], at: number): OpeningHit | null {
  for (let i = Math.min(at, 40); i > 0; i--) {
    const idx = byKey.get(keyOf(fens[i]));
    if (idx === undefined) continue;
    const [eco, n, moves] = D.lines[idx];
    return { eco, name: D.names[n], note: noteFor(D.names[n], eco), moves, ply: i };
  }
  return null;
}

export function detectCheckers(plies: Ply[], at: number): OpeningHit | null {
  const line = plies.slice(0, at).map((p) => p.text).join(' ');
  let best: OpeningHit | null = null;
  for (const o of CHECKERS_OPENINGS)
    if ((line + ' ').startsWith(o.moves + ' ') && (!best || o.moves.length > best.moves.length))
      best = { eco: '', name: o.name, note: o.note, moves: o.moves, ply: o.moves.split(' ').length };
  return best;
}

export const detect = (kind: GameKind, plies: Ply[], positions: string[], at: number): OpeningHit | null =>
  kind === 'chess' ? detectChess(positions, at) : kind === 'american' ? detectCheckers(plies, at) : null;

export interface BookLine { eco: string; name: string; moves: string }
const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, '').toLowerCase();
const index = D.lines.map(([eco, n, moves]) => ({ eco, name: D.names[n], moves, hay: `${eco} ${fold(D.names[n])}`.toLowerCase() }));
export const TOTAL_LINES = D.lines.length;

/** Every word must appear in the ECO code or name. Longer lines come first so previews have something to show. */
export function searchOpenings(q: string, limit = 60): BookLine[] {
  const words = fold(q).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const best = new Map<string, BookLine>();
  for (const l of index) {
    if (!words.every((w) => l.hay.includes(w))) continue;
    const had = best.get(l.name);
    if (!had || l.moves.length > had.moves.length) best.set(l.name, { eco: l.eco, name: l.name, moves: l.moves });
  }
  return [...best.values()].sort((a, b) => a.name.length - b.name.length).slice(0, limit);
}
