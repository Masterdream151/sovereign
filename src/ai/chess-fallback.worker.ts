/** Used only when Stockfish cannot start. chess.js answers every legality question; this file only searches. */
import { Chess, type Move } from 'chess.js';

const V: Record<string, number> = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
let deadline = 0, halted = false;

function evaluate(c: Chess): number {
  let s = 0;
  const board = c.board();
  for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
    const p = board[r][f];
    if (!p) continue;
    const up = p.color === 'w' ? 7 - r : r;
    const centre = 3.5 - Math.max(Math.abs(f - 3.5), Math.abs(r - 3.5));
    let v = V[p.type];
    if (p.type === 'p') v += up * up * 1.6 + (f > 1 && f < 6 ? centre * 7 : 0);
    else if (p.type === 'n') v += centre * 13;
    else if (p.type === 'b') v += centre * 6 + (up > 0 ? 8 : 0);
    else if (p.type === 'k') v += up === 0 && (f < 3 || f > 5) ? 24 : -up * 9;
    else if (p.type === 'q') v += centre * 2;
    s += p.color === 'w' ? v : -v;
  }
  return c.turn() === 'w' ? s : -s;
}
const order = (ms: Move[]) =>
  ms.sort((a, b) => (b.captured ? V[b.captured] * 10 - V[b.piece] : 0) + (b.promotion ? 800 : 0) - ((a.captured ? V[a.captured] * 10 - V[a.piece] : 0) + (a.promotion ? 800 : 0)));

function search(c: Chess, depth: number, alpha: number, beta: number, ply: number): number {
  if (performance.now() > deadline) { halted = true; return 0; }
  if (depth <= 0) {
    const stand = evaluate(c);
    if (stand >= beta || depth < -4) return stand;
    alpha = Math.max(alpha, stand);
  }
  let moves = c.moves({ verbose: true }) as Move[];
  if (!moves.length) return c.inCheck() ? -30000 + ply : 0;
  if (depth <= 0) moves = moves.filter((m) => m.captured);
  for (const m of order(moves)) {
    c.move(m);
    const v = -search(c, depth - 1, -beta, -alpha, ply + 1);
    c.undo();
    if (halted) return 0;
    if (v >= beta) return v;
    if (v > alpha) alpha = v;
  }
  return alpha;
}

self.onmessage = (e: MessageEvent<{ id: number; position: string; depth: number; ms: number; noise: number }>) => {
  const { id, position, depth, ms, noise } = e.data;
  const c = new Chess(position);
  deadline = performance.now() + ms; halted = false;
  let root = (c.moves({ verbose: true }) as Move[]).map((m) => ({ m, val: 0 }));
  root = order(root.map((r) => r.m)).map((m) => ({ m, val: 0 }));
  let done = 0;
  for (let d = 1; d <= depth; d++) {
    const round: typeof root = [];
    for (const { m } of root) {
      c.move(m);
      const val = -search(c, d - 1, -99999, 99999, 1);
      c.undo();
      if (halted) break;
      round.push({ m, val });
    }
    if (halted) break;
    root = round.sort((a, b) => b.val - a.val);
    done = d;
  }
  const sign = c.turn() === 'w' ? 1 : -1;
  const pick = noise ? root.map((r) => ({ r, v: r.val + (Math.random() - 0.5) * 2 * noise })).sort((a, b) => b.v - a.v)[0]?.r : root[0];
  const key = pick ? pick.m.from + pick.m.to + (pick.m.promotion ?? '') : null;
  self.postMessage({ id, best: key, depth: done, pv: key ? [key] : [], score: (root[0]?.val ?? 0) * sign });
};
