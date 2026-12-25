import type { MoveOption, Outcome, PieceState, Ply, RulesGame, Side, Snapshot, Sq } from './types';
import { AMERICAN, INTERNATIONAL, apply, encode, generate, notate, startBoard, topology, decode, type DMove, type Variant } from './draughts-core';

const sideOf = (n: number): Side => (n > 0 ? 'w' : 'b');

interface Clock { quiet: number; lone: number }

/** American (8x8) and International (10x10) draughts with identity-tracked pieces. */
export class CheckersGame implements RulesGame {
  readonly kind: 'american' | 'international';
  readonly size: number;
  readonly plies: Ply[] = [];
  readonly snapshots: Snapshot[] = [];
  readonly variant: Variant;
  private readonly start: string;
  private boards: Int8Array[] = [];
  private sides: (1 | -1)[] = [];
  private clocks: Clock[] = [];
  private keys: string[] = [];
  private legal: DMove[] | null = null;

  constructor(kind: 'american' | 'international', from?: string) {
    this.kind = kind;
    this.variant = kind === 'american' ? AMERICAN : INTERNATIONAL;
    this.size = this.variant.size;
    const init = from ? decode(from) : { b: startBoard(this.variant), side: this.variant.first };
    this.start = encode(this.variant, init.b, init.side);
    this.push(init.b, init.side, { quiet: 0, lone: 0 });
    const snap: PieceState[] = [];
    let id = 0;
    init.b.forEach((c, i) => {
      if (c) snap.push({ id: id++, side: sideOf(c), type: Math.abs(c) === 2 ? 'king' : 'man', at: this.sq(i) });
    });
    this.snapshots.push(snap);
  }

  private push(b: Int8Array, side: 1 | -1, clock: Clock) {
    this.boards.push(b); this.sides.push(side); this.clocks.push(clock);
    this.keys.push(encode(this.variant, b, side));
    this.legal = null;
  }

  /** Index to file / rank as White sees it. */
  sq(i: number): Sq {
    const { row, col } = topology(this.variant);
    return { f: col[i], r: this.size - 1 - row[i] };
  }

  private get board() { return this.boards[this.boards.length - 1]; }
  private get stm() { return this.sides[this.sides.length - 1]; }
  private moves() { return (this.legal ??= generate(this.variant, this.board.slice(), this.stm)); }

  turn(): Side { return sideOf(this.stm); }
  position(at = this.plies.length) { return this.keys[at]; }

  options(): MoveOption[] {
    if (this.outcome().over) return [];
    return this.moves().map((m) => ({
      key: notate(m),
      from: this.sq(m.path[0]),
      to: this.sq(m.path[m.path.length - 1]),
      path: m.path.map((i) => this.sq(i)),
      captures: m.caps.map((i) => this.sq(i)),
    }));
  }

  /** Accepts "11-15", a full chain "22x15x8", or a short "22x8" when it is unambiguous. */
  play(key: string): Ply | null {
    const k = key.trim().replace(/[–—]/g, '-').replace(/[×:]/g, 'x');
    let m = this.moves().find((x) => notate(x) === k);
    if (!m) {
      const nums = k.split(/[-x]/).map(Number);
      const hits = this.moves().filter((x) => x.path[0] + 1 === nums[0] && x.path[x.path.length - 1] + 1 === nums[nums.length - 1]);
      if (hits.length === 1 && nums.length === 2) m = hits[0];
    }
    if (!m || this.outcome().over) return null;

    const b = this.board.slice();
    const before = b[m.path[0]];
    const prev = this.snapshots[this.snapshots.length - 1];
    const next: Snapshot = prev.map((p) => ({ ...p }));
    const at = (i: number) => { const s = this.sq(i); return next.find((p) => p.at && p.at.f === s.f && p.at.r === s.r)!; };
    const mover = at(m.path[0]);
    const captures = m.caps.map((c, leg) => {
      const victim = at(c);
      victim.taken = next.filter((p) => !p.at && p.side === victim.side).length;
      victim.at = null;
      return { id: victim.id, leg };
    });
    apply(this.variant, b, m);
    const to = m.path[m.path.length - 1];
    mover.at = this.sq(to);
    const crowned = Math.abs(before) === 1 && Math.abs(b[to]) === 2;
    if (crowned) mover.type = 'king';

    const ply: Ply = {
      n: this.plies.length, side: this.turn(), text: notate(m), key: notate(m), pieceId: mover.id,
      from: this.sq(m.path[0]), to: this.sq(to), path: m.path.map((i) => this.sq(i)), captures,
      promoted: crowned ? 'king' : undefined,
    };
    const last = this.clocks[this.clocks.length - 1];
    const quiet = m.caps.length || Math.abs(before) === 1 ? 0 : last.quiet + 1;
    this.plies.push(ply);
    this.snapshots.push(next);
    this.push(b, -this.stm as 1 | -1, { quiet, lone: this.loneKing(b) ? last.lone + 1 : 0 });
    return ply;
  }

  /** International endings where a single king faces at most three pieces including a king. */
  private loneKing(b: Int8Array): number {
    if (this.kind !== 'international') return 0;
    const n = (s: number, k: number) => b.reduce((a, c) => a + (c === s * k ? 1 : 0), 0);
    for (const s of [1, -1]) {
      if (n(s, 1) === 0 && n(s, 2) === 1) {
        const men = n(-s, 1), kings = n(-s, 2);
        if (kings >= 1 && men + kings <= 2) return 10; // five moves each
        if (kings >= 1 && men + kings === 3) return 32; // sixteen moves each
      }
    }
    return 0;
  }

  undo(): Ply | null {
    if (!this.plies.length) return null;
    this.boards.pop(); this.sides.pop(); this.clocks.pop(); this.keys.pop(); this.snapshots.pop();
    this.legal = null;
    return this.plies.pop()!;
  }

  outcome(): Outcome {
    const moves = this.moves();
    if (!moves.length) {
      const any = this.board.some((c) => c * this.stm > 0);
      return { over: true, winner: this.stm === 1 ? 'b' : 'w', reason: any ? 'No legal move' : 'All pieces captured' };
    }
    const now = this.keys[this.keys.length - 1];
    if (this.keys.filter((k) => k === now).length >= 3) return { over: true, reason: 'Threefold repetition' };
    const c = this.clocks[this.clocks.length - 1];
    if (this.kind === 'american' && c.quiet >= 80) return { over: true, reason: 'Forty-move rule' };
    if (this.kind === 'international') {
      if (c.quiet >= 50) return { over: true, reason: 'Twenty-five-move rule' };
      const cap = this.loneKing(this.board);
      if (cap && c.lone > cap) return { over: true, reason: 'Lone-king rule' };
    }
    return { over: false };
  }

  /** True when the side to move is obliged to capture */
  mustCapture() { return !!this.moves()[0]?.caps.length; }
  checkSquare() { return null; }

  exportText(tags: Record<string, string> = {}): string {
    const all: Record<string, string> = { Event: 'Sovereign', ...tags, GameType: this.kind === 'american' ? '21' : '20' };
    const custom = this.start !== encode(this.variant, startBoard(this.variant), this.variant.first);
    if (custom) { all.SetUp = '1'; all.FEN = this.fen(0); }
    const head = Object.entries(all).map(([k, v]) => `[${k} "${v}"]`).join('\n');
    let body = '', line = '';
    this.plies.forEach((p, i) => {
      const tok = (i % 2 === 0 ? `${i / 2 + 1}. ` : '') + p.text + ' ';
      if ((line + tok).length > 80) { body += line.trimEnd() + '\n'; line = ''; }
      line += tok;
    });
    return `${head}\n\n${body}${line}${all.Result ?? '*'}\n`;
  }

  /** PDN FEN, e.g. W:W21,22,K30:B1,2,3 */
  fen(at = this.plies.length): string {
    const b = this.boards[at];
    const list = (s: number) => Array.from(b).flatMap((c, i) => (c * s > 0 ? [(Math.abs(c) === 2 ? 'K' : '') + (i + 1)] : [])).join(',');
    return `${this.sides[at] === 1 ? 'W' : 'B'}:W${list(1)}:B${list(-1)}`;
  }
}
