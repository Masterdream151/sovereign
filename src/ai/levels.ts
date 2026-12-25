/** Eight strengths shared by both games. Elo figures are approximate and shown as such. */
export interface Level { name: string; elo: string; chess: ChessLevel; checkers: CheckersLevel }
export interface ChessLevel { skill: number; depth?: number; movetime: number; /** centipawn softness for choosing among candidate moves */ soft?: number }
export interface CheckersLevel { depth: number; ms: number; noise: number }

export const LEVELS: Level[] = [
  { name: 'Newcomer', elo: '~600', chess: { skill: 0, depth: 1, movetime: 80, soft: 190 }, checkers: { depth: 1, ms: 60, noise: 90 } },
  { name: 'Casual', elo: '~900', chess: { skill: 4, depth: 2, movetime: 100, soft: 100 }, checkers: { depth: 2, ms: 100, noise: 50 } },
  { name: 'Regular', elo: '~1200', chess: { skill: 8, depth: 4, movetime: 150, soft: 55 }, checkers: { depth: 4, ms: 200, noise: 28 } },
  { name: 'Club', elo: '~1500', chess: { skill: 5, depth: 6, movetime: 200 }, checkers: { depth: 6, ms: 350, noise: 14 } },
  { name: 'Tournament', elo: '~1800', chess: { skill: 10, depth: 9, movetime: 350 }, checkers: { depth: 8, ms: 600, noise: 6 } },
  { name: 'Expert', elo: '~2100', chess: { skill: 14, depth: 12, movetime: 600 }, checkers: { depth: 11, ms: 900, noise: 2 } },
  { name: 'Master', elo: '~2400', chess: { skill: 18, movetime: 900 }, checkers: { depth: 15, ms: 1400, noise: 0 } },
  { name: 'Sovereign', elo: '2700+', chess: { skill: 20, movetime: 1800 }, checkers: { depth: 40, ms: 2400, noise: 0 } },
];
