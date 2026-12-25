import { apply, generate, notate, topology, unapply, type DMove, type Variant } from '../rules/draughts-core';

export interface SearchResult { best: string | null; score: number; depth: number; nodes: number; pv: string[] }

const WIN = 30000;

/** Iterative-deepening alpha-beta with a transposition table. Scores are from the mover's side. */
export class CheckersSearch {
  private readonly zob: Int32Array;
  private readonly turnKey = 0x5bd1e995;
  private ttKey = new Int32Array(1 << 18);
  private ttInfo = new Int32Array(1 << 18); // depth << 2 | flag
  private ttVal = new Int16Array(1 << 18);
  private ttMove = new Int16Array(1 << 18);
  private history: Int32Array;
  private deadline = 0;
  private nodes = 0;
  private halted = false;
  private line = new Set<number>();

  constructor(private v: Variant) {
    let s = 0x9e3779b9;
    const rnd = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return s | 0; };
    this.zob = Int32Array.from({ length: v.squares * 5 }, rnd);
    this.history = new Int32Array(v.squares * v.squares);
  }

  private hash(b: Int8Array, side: number) {
    let h = side === 1 ? this.turnKey : 0;
    for (let i = 0; i < b.length; i++) if (b[i]) h ^= this.zob[i * 5 + b[i] + 2];
    return h | 0;
  }

  evaluate(b: Int8Array, side: number): number {
    const { row, col } = topology(this.v);
    const n = this.v.size, king = this.v.flyingKings ? 310 : 142;
    let s = 0, wm = 0, bm = 0, wk = 0, bk = 0, total = 0;
    for (let i = 0; i < b.length; i++) {
      const c = b[i];
      if (!c) continue;
      total++;
      const edge = col[i] === 0 || col[i] === n - 1;
      const mid = Math.min(col[i], n - 1 - col[i]);
      if (c === 1) {
        wm++;
        const adv = n - 1 - row[i];
        s += adv * 2 + (adv >= n - 3 ? 5 : 0) + mid + (row[i] === n - 1 ? 7 : 0) - (edge ? 2 : 0);
      } else if (c === -1) {
        bm++;
        const adv = row[i];
        s -= adv * 2 + (adv >= n - 3 ? 5 : 0) + mid + (row[i] === 0 ? 7 : 0) - (edge ? 2 : 0);
      } else if (c === 2) { wk++; s += mid * 3 + Math.min(row[i], n - 1 - row[i]) * 2; }
      else { bk++; s -= mid * 3 + Math.min(row[i], n - 1 - row[i]) * 2; }
    }
    const w = wm * 100 + wk * king, d = bm * 100 + bk * king;
    s += w - d;
    // Ahead on material, trade down.
    if (w !== d) s += Math.round(((w - d) * (this.v.squares - total)) / (this.v.squares * 5));
    return s * side;
  }

  private negamax(b: Int8Array, side: 1 | -1, depth: number, ply: number, alpha: number, beta: number): number {
    if ((++this.nodes & 1023) === 0 && performance.now() > this.deadline) this.halted = true;
    if (this.halted) return 0;
    const moves = generate(this.v, b, side);
    if (!moves.length) return -WIN + ply;
    const capture = moves[0].caps.length > 0;
    if (depth <= 0 && !capture) return this.evaluate(b, side);
    if (ply > 60) return this.evaluate(b, side);
    if (capture && moves.length === 1) depth++; // forced replies cost nothing

    const h = this.hash(b, side), slot = h & 0x3ffff;
    if (ply > 0 && this.line.has(h)) return 0;
    let hashMove = -1;
    if (this.ttKey[slot] === h && this.ttInfo[slot]) {
      const info = this.ttInfo[slot], val = this.ttVal[slot], flag = info & 3;
      hashMove = this.ttMove[slot];
      if (info >> 2 >= depth && ply > 0 && Math.abs(val) < WIN - 200) {
        if (flag === 1 || (flag === 2 && val >= beta) || (flag === 3 && val <= alpha)) return val;
      }
    }
    const sq = this.v.squares;
    const key = (m: DMove) => m.path[0] * sq + m.path[m.path.length - 1];
    if (moves.length > 1)
      moves.sort((x, y) =>
        (key(y) === hashMove ? 1e9 : y.caps.length * 1e6 + this.history[key(y)]) -
        (key(x) === hashMove ? 1e9 : x.caps.length * 1e6 + this.history[key(x)]));

    const alpha0 = alpha;
    let best = -WIN * 2, bestKey = -1;
    this.line.add(h);
    for (let i = 0; i < moves.length; i++) {
      const m = moves[i], u = apply(this.v, b, m);
      let val: number;
      if (i > 3 && depth > 2 && !capture) {
        val = -this.negamax(b, -side as 1 | -1, depth - 2, ply + 1, -alpha - 1, -alpha);
        if (val > alpha) val = -this.negamax(b, -side as 1 | -1, depth - 1, ply + 1, -beta, -alpha);
      } else val = -this.negamax(b, -side as 1 | -1, depth - 1, ply + 1, -beta, -alpha);
      unapply(b, m, u);
      if (this.halted) { this.line.delete(h); return 0; }
      if (val > best) { best = val; bestKey = key(m); }
      if (val > alpha) alpha = val;
      if (alpha >= beta) { this.history[key(m)] += depth * depth; break; }
    }
    this.line.delete(h);
    this.ttKey[slot] = h;
    this.ttInfo[slot] = (Math.max(1, depth) << 2) | (best <= alpha0 ? 3 : best >= beta ? 2 : 1);
    this.ttVal[slot] = best;
    this.ttMove[slot] = bestKey;
    return best;
  }

  search(board: Int8Array, side: 1 | -1, maxDepth: number, ms: number, noise = 0): SearchResult {
    this.deadline = performance.now() + ms;
    this.nodes = 0; this.halted = false; this.history.fill(0); this.line.clear();
    const b = board.slice();
    let root = generate(this.v, b, side).map((m) => ({ m, val: 0 }));
    if (!root.length) return { best: null, score: -WIN, depth: 0, nodes: 0, pv: [] };
    let done = 0;
    this.line.add(this.hash(b, side));
    for (let d = 1; d <= maxDepth; d++) {
      let alpha = -WIN * 2;
      const round: typeof root = [];
      for (const { m } of root) {
        const u = apply(this.v, b, m);
        // With noise every root move needs a true score, so keep the window open.
        const val = -this.negamax(b, -side as 1 | -1, d - 1, 1, -WIN * 2, noise ? WIN * 2 : -alpha);
        unapply(b, m, u);
        if (this.halted) break;
        round.push({ m, val });
        if (val > alpha) alpha = val;
      }
      if (this.halted) break;
      root = round.sort((x, y) => y.val - x.val);
      done = d;
      if (Math.abs(root[0].val) > WIN - 200) break;
      if (root.length === 1 && d >= 6) break;
    }
    const score = root[0].val;
    let pick = root[0];
    if (noise && root.length > 1) {
      const rated = root.map((r) => ({ r, v: r.val + (Math.random() + Math.random() - 1) * noise * 2 }));
      pick = rated.sort((x, y) => y.v - x.v)[0].r;
    }
    const pv = [notate(pick.m)];
    return { best: pv[0], score, depth: done, nodes: this.nodes, pv };
  }
}
