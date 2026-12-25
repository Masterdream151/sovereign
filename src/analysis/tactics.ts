import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';
import type { Ply, Sq } from '../rules/types';
import { toName, toSq } from '../rules/chess';

export type TacticKind = 'fork' | 'pin' | 'skewer' | 'discovered' | 'double' | 'sacrifice';
export interface Tactic { kind: TacticKind; title: string; detail: string; from: Sq; targets: Sq[] }

const VAL: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3.2, r: 5, q: 9, k: 99 };
export const NAME: Record<string, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]], ORTH = [[1, 0], [-1, 0], [0, 1], [0, -1]];

interface P { sq: Square; type: PieceSymbol; color: Color }
const all = (c: Chess): P[] => c.board().flat().filter(Boolean).map((p) => ({ sq: p!.square, type: p!.type, color: p!.color }));

/** Static exchange on one square, ignoring x-rays: what `by` nets by starting to capture there. */
export function exchange(c: Chess, sq: Square, by: Color): number {
  const target = c.get(sq);
  if (!target) return 0;
  const val = (s: Square) => VAL[c.get(s)!.type];
  const us = c.attackers(sq, by).map(val).sort((a, b) => a - b);
  const them = c.attackers(sq, by === 'w' ? 'b' : 'w').map(val).sort((a, b) => a - b);
  const go = (gain: number, a: number[], d: number[]): number => {
    if (!a.length || (a[0] === 99 && d.length)) return 0;
    return Math.max(0, gain - go(a[0], d, a.slice(1)));
  };
  return go(VAL[target.type], us, them);
}

interface Ray { slider: P; front: P; back: P }
/** Every slider of `side` that sees two enemy men in a row. */
function rays(c: Chess, side: Color): Ray[] {
  const out: Ray[] = [];
  for (const s of all(c)) {
    if (s.color !== side || !'brq'.includes(s.type)) continue;
    const dirs = s.type === 'b' ? DIAG : s.type === 'r' ? ORTH : [...DIAG, ...ORTH];
    const o = toSq(s.sq);
    for (const [df, dr] of dirs) {
      const seen: P[] = [];
      for (let f = o.f + df, r = o.r + dr; f >= 0 && r >= 0 && f < 8 && r < 8 && seen.length < 2; f += df, r += dr) {
        const sq = toName({ f, r }), p = c.get(sq);
        if (p) seen.push({ sq, type: p.type, color: p.color });
      }
      if (seen.length === 2 && seen[0].color !== side && seen[1].color !== side) out.push({ slider: s, front: seen[0], back: seen[1] });
    }
  }
  return out;
}
const rayId = (r: Ray) => r.slider.type + r.front.sq + r.back.sq;

/** What the move just played creates. Heuristic: it reads the board, it does not calculate. */
export function findTactics(before: string, after: string, ply: Ply): Tactic[] {
  const a = new Chess(after), b = new Chess(before);
  const me = ply.side as Color, foe: Color = me === 'w' ? 'b' : 'w';
  const to = toName(ply.to), mover = a.get(to);
  const out: Tactic[] = [];
  if (!mover || ply.mate) return out;
  const enemies = all(a).filter((p) => p.color === foe);
  const king = enemies.find((p) => p.type === 'k')!;

  // Checks by a piece other than the one that moved
  if (ply.check) {
    const givers = a.attackers(king.sq, me);
    const hidden = givers.filter((g) => g !== to && !(ply.escort && g === toName(ply.escort.to)));
    if (givers.length > 1) out.push({ kind: 'double', title: 'Double check', detail: 'Two pieces give check at once. Only the king can answer.', from: ply.to, targets: [toSq(king.sq)] });
    else if (hidden.length) out.push({ kind: 'discovered', title: 'Discovered check', detail: `The ${NAME[a.get(hidden[0])!.type]} on ${hidden[0]} is unmasked.`, from: toSq(hidden[0]), targets: [toSq(king.sq)] });
  }

  // Fork: the moved piece hits two or more things worth taking, and cannot simply be picked off
  const lost = exchange(a, to, foe);
  const safe = lost < 1 || (ply.check && !a.attackers(to, foe).length);
  if (safe) {
    const hit = enemies.filter((p) => {
      if (!a.attackers(p.sq, me).includes(to)) return false;
      if (p.type === 'k') return true;
      if (VAL[p.type] > VAL[mover.type] + 0.5) return true;
      return p.type !== 'p' && !a.attackers(p.sq, foe).length;
    });
    if (hit.length >= 2) {
      const royal = hit.some((p) => p.type === 'k') && hit.some((p) => p.type === 'q');
      hit.sort((x, y) => VAL[y.type] - VAL[x.type]);
      const list = hit.slice(0, 3).map((p) => NAME[p.type]);
      out.push({
        kind: 'fork', title: royal ? 'Royal fork' : 'Fork',
        detail: `The ${NAME[mover.type]} on ${to} attacks ${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}.`,
        from: ply.to, targets: hit.slice(0, 3).map((p) => toSq(p.sq)),
      });
    }
  }

  // Pins and skewers that were not on the board a move ago
  const old = new Set(rays(b, me).map(rayId));
  for (const r of rays(a, me)) {
    if (old.has(rayId(r))) continue;
    if (exchange(a, r.slider.sq, foe) >= 1) continue;
    const f = VAL[r.front.type], k = VAL[r.back.type], s = VAL[r.slider.type];
    const spots = [toSq(r.front.sq), toSq(r.back.sq)];
    if (r.front.type !== 'p' && r.front.type !== 'k' && k > f + 0.5 && (r.back.type === 'k' || k > s + 0.5)) {
      out.push({
        kind: 'pin', title: r.back.type === 'k' ? 'Absolute pin' : 'Pin',
        detail: `The ${NAME[r.front.type]} on ${r.front.sq} is held in front of the ${NAME[r.back.type]}.`, from: toSq(r.slider.sq), targets: spots,
      });
    } else if (f > k + 0.5 && k >= 3 && (r.front.type === 'k' || f > s + 0.5) && (k > s + 0.5 || !a.attackers(r.back.sq, foe).filter((x) => x !== r.front.sq).length)) {
      out.push({
        kind: 'skewer', title: 'Skewer',
        detail: `When the ${NAME[r.front.type]} steps aside, the ${NAME[r.back.type]} on ${r.back.sq} is exposed.`, from: toSq(r.slider.sq), targets: spots,
      });
    }
  }

  // Material offered on the destination square
  const won = ply.captures.length ? VAL[b.get(ply.enPassant ? toName({ f: ply.to.f, r: ply.from.r }) : to)?.type ?? 'p'] : 0;
  if (mover.type !== 'p' && mover.type !== 'k' && lost - won >= 1.9)
    out.push({ kind: 'sacrifice', title: 'Sacrifice', detail: `The ${NAME[mover.type]} is offered on ${to}.`, from: ply.to, targets: [ply.to] });

  const rank: Record<TacticKind, number> = { double: 0, fork: 1, discovered: 2, skewer: 3, pin: 4, sacrifice: 5 };
  return out.sort((x, y) => rank[x.kind] - rank[y.kind]);
}
