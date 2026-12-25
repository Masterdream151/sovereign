import { decode } from '../rules/draughts-core';
import { CheckersSearch } from './checkers-search';

const engines = new Map<string, CheckersSearch>();
self.onmessage = (e: MessageEvent<{ id: number; position: string; depth: number; ms: number; noise: number }>) => {
  const { id, position, depth, ms, noise } = e.data;
  const { v, b, side } = decode(position);
  let s = engines.get(v.id);
  if (!s) engines.set(v.id, (s = new CheckersSearch(v)));
  const r = s.search(b, side, depth, ms, noise);
  self.postMessage({ id, best: r.best, depth: r.depth, pv: r.pv, score: r.score * side });
};
