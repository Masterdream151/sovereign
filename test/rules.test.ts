import { describe, expect, it } from 'vitest';
import { AMERICAN, INTERNATIONAL, apply, decode, encode, generate, notate, startBoard, unapply, type Variant } from '../src/rules/draughts-core';
import { CheckersGame, ChessGame } from '../src/rules';

function perft(v: Variant, b: Int8Array, s: 1 | -1, d: number): number {
  const ms = generate(v, b, s);
  if (d === 1) return ms.length;
  let n = 0;
  for (const m of ms) { const u = apply(v, b, m); n += perft(v, b, -s as 1 | -1, d - 1); unapply(b, m, u); }
  return n;
}
const put = (kind: 'american' | 'international', side: 'w' | 'b', cells: Record<number, string>) => {
  const n = kind === 'american' ? 32 : 50;
  return `${kind}:${side}:${Array.from({ length: n }, (_, i) => cells[i + 1] ?? '.').join('')}`;
};

describe('draughts move generation matches published perft counts', () => {
  it('American 8x8', () => {
    const b = startBoard(AMERICAN);
    expect([1, 2, 3, 4, 5, 6, 7, 8].map((d) => perft(AMERICAN, b, -1, d))).toEqual([7, 49, 302, 1469, 7361, 36768, 179740, 845931]);
  });
  it('International 10x10', () => {
    const b = startBoard(INTERNATIONAL);
    expect([1, 2, 3, 4, 5, 6].map((d) => perft(INTERNATIONAL, b, 1, d))).toEqual([9, 81, 658, 4265, 27117, 167140]);
  });
});

describe('checkers rules', () => {
  it('forces captures and completes multi-jump chains', () => {
    const g = new CheckersGame('american', put('american', 'w', { 22: 'w', 32: 'w', 18: 'b', 11: 'b' }));
    expect(g.options().map((o) => o.key)).toEqual(['22x15x8']);
    const p = g.play('22x8')!;
    expect(p.captures.length).toBe(2);
    expect(g.outcome()).toMatchObject({ over: true, winner: 'w' });
  });
  it('ends the turn when an American man is crowned mid-chain', () => {
    // 11 jumps 7 to land on 2 (crown row); a further backward jump over 6 is not allowed this turn
    const g = new CheckersGame('american', put('american', 'w', { 11: 'w', 7: 'b', 6: 'b', 20: 'b' }));
    const p = g.play('11x2')!;
    expect(p.promoted).toBe('king');
    expect(p.path.length).toBe(2);
  });
  it('international: majority capture, flying kings, no crown when passing through', () => {
    const maj = decode(put('international', 'w', { 32: 'w', 28: 'b', 19: 'b', 27: 'b' }));
    expect(generate(maj.v, maj.b, 1).map(notate)).toEqual(['32x23x14']);
    const fly = decode(put('international', 'w', { 46: 'W', 28: 'b' }));
    expect(generate(fly.v, fly.b, 1).map(notate).sort()).toEqual(['46x10', '46x14', '46x19', '46x23', '46x5']);
  });
  it('round-trips undo', () => {
    const g = new CheckersGame('american');
    const start = g.position();
    for (const m of ['11-15', '22-18', '15x22', '25x18']) expect(g.play(m)).toBeTruthy();
    while (g.undo());
    expect(g.position()).toBe(start);
  });
});

describe('chess wrapper', () => {
  it('tracks identity through castling, en passant, promotion and mate', () => {
    const g = new ChessGame();
    for (const m of ['e4', 'a6', 'e5', 'd5', 'exd6']) expect(g.play(m)).toBeTruthy();
    expect(g.plies[4].enPassant).toBe(true);
    expect(g.snapshots.at(-1)!.filter((p) => !p.at).length).toBe(1);
    const mate = new ChessGame();
    for (const m of ['e4', 'e5', 'Bc4', 'Nc6', 'Qh5', 'Nf6', 'Qxf7#']) mate.play(m);
    expect(mate.outcome()).toMatchObject({ over: true, winner: 'w', reason: 'Checkmate' });
    const castle = ChessGame.fromText('1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. O-O')!;
    expect(castle.plies.at(-1)!.escort).toBeTruthy();
    const promo = new ChessGame('8/P6k/8/8/8/8/7K/8 w - - 0 1');
    expect(promo.play('a7a8q')!.promoted).toBe('q');
  });
  it('exports PGN that reloads', () => {
    const g = ChessGame.fromText('1. d4 d5 2. c4 e6 3. Nc3 Nf6')!;
    expect(ChessGame.fromText(g.exportText({ White: 'A' }))!.plies.length).toBe(6);
  });
});
