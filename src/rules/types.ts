/** Shared vocabulary for every rules engine. Nothing in this folder may import from /scene or /ui. */
export type Side = 'w' | 'b';
export type GameKind = 'chess' | 'american' | 'international';
export type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k' | 'man' | 'king';

/** A square is addressed by file (0 = a / left from White) and rank (0 = White's home row). */
export interface Sq { f: number; r: number }

export interface PieceState {
  id: number;
  side: Side;
  type: PieceType;
  /** null once captured */
  at: Sq | null;
  /** order in which it was captured (0-based, per side), when captured */
  taken?: number;
}

export type Snapshot = PieceState[];

export interface Ply {
  n: number;
  side: Side;
  /** SAN for chess, PDN-style for draughts */
  text: string;
  /** Canonical text that can be fed back into `play()` */
  key: string;
  pieceId: number;
  from: Sq;
  to: Sq;
  /** Every square the piece touches, including start and end */
  path: Sq[];
  /** Captured piece ids, aligned with the leg of `path` during which they fall */
  captures: { id: number; leg: number }[];
  /** A second piece that moves with this one (castling rook) */
  escort?: { id: number; from: Sq; to: Sq };
  promoted?: PieceType;
  castle?: boolean;
  enPassant?: boolean;
  check?: boolean;
  mate?: boolean;
}

export interface Outcome {
  over: boolean;
  winner?: Side;
  /** Sentence-case reason, e.g. "Checkmate" */
  reason?: string;
}

/** A legal move as the interface needs to see it */
export interface MoveOption {
  key: string;
  from: Sq;
  to: Sq;
  path: Sq[];
  captures: Sq[];
  promotion?: PieceType;
}

export interface RulesGame {
  readonly kind: GameKind;
  readonly size: number;
  readonly plies: Ply[];
  /** snapshots[i] is the position before ply i; the last entry is the live position */
  readonly snapshots: Snapshot[];
  turn(): Side;
  /** Position string for engines: FEN for chess, compact board string for draughts */
  position(atPly?: number): string;
  options(): MoveOption[];
  play(key: string): Ply | null;
  undo(): Ply | null;
  outcome(): Outcome;
  /** Square of the side-to-move's king if it stands in check */
  checkSquare(atPly?: number): Sq | null;
  /** PGN or PDN */
  exportText(tags?: Record<string, string>): string;
}

export const sameSq = (a: Sq | null | undefined, b: Sq | null | undefined) =>
  !!a && !!b && a.f === b.f && a.r === b.r;
export const other = (s: Side): Side => (s === 'w' ? 'b' : 'w');
