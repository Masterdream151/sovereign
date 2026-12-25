import { ChessGame } from './chess';
import { CheckersGame } from './checkers';
import type { GameKind, RulesGame } from './types';
export * from './types';
export { ChessGame, CheckersGame };
export const createGame = (kind: GameKind, from?: string): RulesGame =>
  kind === 'chess' ? new ChessGame(from) : new CheckersGame(kind, from);
