import { Chess, type Move, type Square } from 'chess.js';
import type { MoveOption, Outcome, PieceState, PieceType, Ply, RulesGame, Side, Snapshot, Sq } from './types';

export const toSq = (s: string): Sq => ({ f: s.charCodeAt(0) - 97, r: s.charCodeAt(1) - 49 });
export const toName = (s: Sq) => (String.fromCharCode(97 + s.f) + (s.r + 1)) as Square;

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/** Thin, identity-tracking wrapper. Every legality question is answered by chess.js. */
export class ChessGame implements RulesGame {
  readonly kind = 'chess' as const;
  readonly size = 8;
  readonly plies: Ply[] = [];
  readonly snapshots: Snapshot[] = [];
  readonly fens: string[] = [];
  private c: Chess;

  constructor(fen = START) {
    this.c = new Chess(fen);
    this.fens.push(this.c.fen());
    this.snapshots.push(this.readBoard());
  }

  private readBoard(): Snapshot {
    const out: PieceState[] = [];
    let id = 0;
    for (const row of this.c.board())
      for (const p of row)
        if (p) out.push({ id: id++, side: p.color as Side, type: p.type as PieceType, at: toSq(p.square) });
    return out;
  }

  turn(): Side { return this.c.turn() as Side; }
  position(at = this.plies.length) { return this.fens[at]; }

  options(): MoveOption[] {
    if (this.outcome().over) return [];
    return (this.c.moves({ verbose: true }) as Move[]).map((m) => ({
      key: m.from + m.to + (m.promotion ?? ''),
      from: toSq(m.from),
      to: toSq(m.to),
      path: [toSq(m.from), toSq(m.to)],
      captures: m.captured ? [this.captureSquare(m)] : [],
      promotion: m.promotion as PieceType | undefined,
    }));
  }

  private captureSquare(m: Move): Sq {
    const to = toSq(m.to);
    return m.isEnPassant() ? { f: to.f, r: toSq(m.from).r } : to;
  }

  /** Accepts long algebraic ("e2e4", "e7e8q") or SAN ("Nf3"). */
  play(key: string): Ply | null {
    let m: Move;
    const uci = /^([a-h][1-8])([a-h][1-8])([qrbn])?$/.exec(key);
    try {
      m = uci
        ? this.c.move({ from: uci[1], to: uci[2], promotion: uci[3] })
        : this.c.move(key, { strict: false });
    } catch { return null; }

    const prev = this.snapshots[this.snapshots.length - 1];
    const next: Snapshot = prev.map((p) => ({ ...p }));
    const find = (s: Sq) => next.find((p) => p.at && p.at.f === s.f && p.at.r === s.r)!;
    const from = toSq(m.from), to = toSq(m.to);
    const mover = find(from);
    const ply: Ply = {
      n: this.plies.length, side: m.color as Side, text: m.san, key: m.from + m.to + (m.promotion ?? ''),
      pieceId: mover.id, from, to, path: [from, to], captures: [],
    };
    if (m.captured) {
      const victim = find(this.captureSquare(m));
      victim.taken = next.filter((p) => !p.at && p.side === victim.side).length;
      victim.at = null;
      ply.captures.push({ id: victim.id, leg: 0 });
      ply.enPassant = m.isEnPassant();
    }
    mover.at = to;
    if (m.promotion) { mover.type = m.promotion as PieceType; ply.promoted = mover.type; }
    if (m.isKingsideCastle() || m.isQueensideCastle()) {
      const rf: Sq = { f: m.isKingsideCastle() ? 7 : 0, r: from.r };
      const rt: Sq = { f: m.isKingsideCastle() ? 5 : 3, r: from.r };
      const rook = find(rf);
      rook.at = rt;
      ply.escort = { id: rook.id, from: rf, to: rt };
      ply.castle = true;
    }
    ply.check = this.c.inCheck();
    ply.mate = this.c.isCheckmate();
    this.plies.push(ply);
    this.snapshots.push(next);
    this.fens.push(this.c.fen());
    return ply;
  }

  undo(): Ply | null {
    if (!this.c.undo()) return null;
    this.snapshots.pop();
    this.fens.pop();
    return this.plies.pop() ?? null;
  }

  outcome(): Outcome {
    const c = this.c;
    if (c.isCheckmate()) return { over: true, winner: c.turn() === 'w' ? 'b' : 'w', reason: 'Checkmate' };
    if (c.isStalemate()) return { over: true, reason: 'Stalemate' };
    if (c.isInsufficientMaterial()) return { over: true, reason: 'Insufficient material' };
    if (c.isThreefoldRepetition()) return { over: true, reason: 'Threefold repetition' };
    if (c.isDrawByFiftyMoves()) return { over: true, reason: 'Fifty-move rule' };
    return { over: false };
  }

  checkSquare(at = this.plies.length): Sq | null {
    if (at > 0 && !this.plies[at - 1].check) return null;
    const c = at === this.plies.length ? this.c : new Chess(this.fens[at]);
    if (!c.inCheck()) return null;
    const k = this.snapshots[at].find((p) => p.type === 'k' && p.side === c.turn());
    return k?.at ?? null;
  }

  exportText(tags: Record<string, string> = {}): string {
    for (const [k, v] of Object.entries(tags)) this.c.setHeader(k, v);
    return this.c.pgn({ maxWidth: 80 });
  }

  /** Rebuilds a game from PGN, or a position from FEN. Returns null when it cannot be read. */
  static fromText(text: string): ChessGame | null {
    const t = text.trim();
    try {
      if (/^[pnbrqkPNBRQK1-8/]+ [wb] /.test(t)) return new ChessGame(t);
      const src = new Chess();
      src.loadPgn(t);
      const g = new ChessGame(src.getHeaders().FEN || undefined);
      for (const san of src.history()) if (!g.play(san)) return null;
      return g.plies.length ? g : null;
    } catch { return null; }
  }
}
