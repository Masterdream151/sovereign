import type { Evaluation } from '../ai/engine';
import type { Side } from '../rules/types';

export type Grade = 'best' | 'good' | 'inaccuracy' | 'mistake' | 'blunder';
/** White's expected score, 0..1 (the logistic curve Lichess publishes for centipawns). */
export const winChance = (e: { cp: number }) => 1 / (1 + Math.exp(-0.00368208 * Math.max(-2500, Math.min(2500, e.cp))));

export function gradeMove(before: Evaluation, after: Evaluation, side: Side, played: string): { grade: Grade; drop: number } {
  const s = side === 'w' ? 1 : -1;
  const drop = (winChance(before) - winChance(after)) * s;
  if (before.best === played) return { grade: 'best', drop: 0 };
  return { grade: drop >= 0.15 ? 'blunder' : drop >= 0.1 ? 'mistake' : drop >= 0.05 ? 'inaccuracy' : 'good', drop };
}

export const showEval = (e: Evaluation | null | undefined, chess = true): string => {
  if (!e) return '–';
  if (e.mate !== undefined) return chess ? (e.mate > 0 ? `M${e.mate}` : `-M${-e.mate}`) : (e.mate > 0 ? 'Light wins' : 'Dark wins');
  const v = e.cp / 100;
  return (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1);
};
