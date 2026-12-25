import { describe, expect, it } from 'vitest';
import { ChessGame, CheckersGame } from '../src/rules';
import { detect, detectChess, searchOpenings, inBook } from '../src/analysis/openings';
import { FAMOUS, CHECKERS_OPENINGS, NOTES } from '../src/data/notes';
import { findTactics } from '../src/analysis/tactics';
import { CheckersSearch } from '../src/ai/checkers-search';
import { AMERICAN, INTERNATIONAL, startBoard } from '../src/rules/draughts-core';
import data from '../src/data/eco.json';

const play = (line: string) => { const g = new ChessGame(); for (const m of line.split(' ')) if (!g.play(m)) throw new Error(`${m} in ${line}`); return g; };
const last = (g: ChessGame) => findTactics(g.fens.at(-2)!, g.fens.at(-1)!, g.plies.at(-1)!);

describe('openings', () => {
  it.each([
    ["Queen's Gambit", 'd4 d5 c4'], ["Queen's Gambit Declined", 'd4 d5 c4 e6'], ["Queen's Gambit Accepted", 'd4 d5 c4 dxc4'],
    ['Sicilian Defense', 'e4 c5'], ['Ruy Lopez', 'e4 e5 Nf3 Nc6 Bb5'], ['Italian Game', 'e4 e5 Nf3 Nc6 Bc4'],
    ["King's Gambit", 'e4 e5 f4'], ['London System', 'd4 d5 Nf3 Nf6 Bf4'], ['London System', 'd4 d5 Bf4'],
    ["Queen's Gambit Declined", 'c4 e6 d4 d5'],
  ])('recognises %s from %s', (name, line) => {
    const g = play(line);
    const hit = detectChess(g.fens, g.plies.length)!;
    expect(hit.name).toContain(name);
    expect(hit.note.length).toBeGreaterThan(20);
  });
  it('gives the London its own note', () => {
    const g = play('d4 d5 Nf3 Nf6 Bf4'); expect(detectChess(g.fens, 5)!.note).toContain('pyramid');
  });
  it('every famous line is legal, 3 to 16 plies, and stays recognised', () => {
    for (const o of FAMOUS) { const g = play(o.moves); expect(detectChess(g.fens, g.plies.length), o.name).toBeTruthy(); expect(inBook(g.fens[3])).toBe(true); }
  });
  it('every note key matches a real opening name', () => {
    const names = (data as any).names as string[];
    const dead = Object.keys(NOTES).filter((k) => !names.some((n) => (k[0] === '*' ? n.includes(k.slice(1)) : n.startsWith(k))));
    expect(dead).toEqual([]);
  });
  it('checkers openings are legal and detected', () => {
    for (const o of CHECKERS_OPENINGS) {
      const g = new CheckersGame('american');
      for (const m of o.moves.split(' ')) expect(g.play(m), `${o.name} ${m}`).toBeTruthy();
      expect(detect('american', g.plies, [], g.plies.length)!.name).toBe(o.name);
    }
  });
  it('searches by name and code', () => {
    expect(searchOpenings('grunfeld')[0].name).toContain('Grünfeld');
    expect(searchOpenings('B90').length).toBeGreaterThan(3);
  });
});

describe('tactics', () => {
  it('sees a royal knight fork', () => {
    const g = new ChessGame('q3k3/8/8/3N4/8/8/8/4K3 w - - 0 1'); g.play('Nc7+');
    expect(last(g)[0]).toMatchObject({ kind: 'fork', title: 'Royal fork' });
  });
  it('sees an absolute pin', () => {
    const g = play('e4 e5 Nf3 d6 d4 Nc6 Bb5');
    expect(last(g).map((t) => t.title)).toContain('Absolute pin');
  });
  it('sees a skewer', () => {
    const g = new ChessGame('8/8/4k3/8/8/8/q3K3/7R w - - 0 1'.replace('q3K3', '4K3').replace('8/8/4k3', '3q4/3k4/8')); g.play('Rd1+');
    expect(last(g).map((t) => t.kind)).toContain('skewer');
  });
  it('sees a discovered check', () => {
    const g = new ChessGame('4k3/8/8/8/4N3/8/8/K3R3 w - - 0 1'); g.play('Nc5+');
    expect(last(g)[0].kind).toBe('discovered');
  });
  it('flags a sacrifice but not a defended trade', () => {
    expect(last(play('e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Nxd5 Nxf7')).map((t) => t.kind)).toContain('sacrifice');
    expect(last(play('e4 e5 Nf3 Nc6 Bb5 a6 Bxc6')).map((t) => t.kind)).not.toContain('sacrifice');
  });
  it('stays quiet on ordinary developing moves', () => {
    for (const l of ['e4', 'e4 e5 Nf3', 'd4 d5 c4', 'e4 e5 Nf3 Nc6 Bc4', 'd4 Nf6 c4 g6 Nc3']) expect(last(play(l)), l).toEqual([]);
  });
});

describe('checkers search', () => {
  it('beats a random mover and never returns an illegal move', () => {
    const s = new CheckersSearch(AMERICAN);
    const g = new CheckersGame('american');
    let n = 0;
    while (!g.outcome().over && n++ < 160) {
      const ops = g.options();
      if (g.turn() === 'b') { const r = s.search((g as any).board, -1, 6, 60); expect(g.play(r.best!), r.best!).toBeTruthy(); }
      else g.play(ops[(n * 7919) % ops.length].key);
    }
    expect(g.outcome().winner).toBe('b');
  });
  it('reaches a useful depth quickly', () => {
    const a = new CheckersSearch(AMERICAN).search(startBoard(AMERICAN), -1, 40, 700);
    const i = new CheckersSearch(INTERNATIONAL).search(startBoard(INTERNATIONAL), 1, 40, 700);
    console.log('8x8 depth', a.depth, a.nodes, a.best, '10x10 depth', i.depth, i.nodes, i.best);
    expect(a.depth).toBeGreaterThan(7); expect(i.depth).toBeGreaterThan(5);
  });
});
