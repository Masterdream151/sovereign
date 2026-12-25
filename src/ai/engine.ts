import type { GameKind } from '../rules/types';
import { LEVELS } from './levels';
import CheckersWorker from './checkers.worker?worker';
import FallbackWorker from './chess-fallback.worker?worker';

/** Scores are always from White's side, in hundredths of a pawn (or man). */
export interface Evaluation { cp: number; mate?: number; best: string | null; pv: string[]; depth: number }

const MATE = 30000;

/** Runs one request at a time against a plain {id,...} worker. */
class SimpleWorker {
  private w: Worker | null = null;
  private seq = 0;
  private waiting = new Map<number, (r: any) => void>();
  constructor(private make: () => Worker) {}
  ask(position: string, depth: number, ms: number, noise: number): Promise<Evaluation> {
    if (!this.w) {
      this.w = this.make();
      this.w.onmessage = (e) => { this.waiting.get(e.data.id)?.(e.data); this.waiting.delete(e.data.id); };
    }
    const id = ++this.seq;
    return new Promise((res) => {
      this.waiting.set(id, (r) => {
        const far = Math.abs(r.score) > MATE - 200;
        res({ cp: r.score, best: r.best, pv: r.pv, depth: r.depth, mate: far ? Math.sign(r.score) * Math.max(1, Math.ceil((MATE - Math.abs(r.score)) / 2)) : undefined });
      });
      this.w!.postMessage({ id, position, depth, ms, noise });
    });
  }
}

/** UCI client for the Stockfish WebAssembly worker. */
class Stockfish {
  private w!: Worker;
  private lines: ((l: string) => void) | null = null;
  readonly ready: Promise<boolean>;
  constructor() { this.ready = this.boot(); }

  private async boot(): Promise<boolean> {
    const url = new URL('engine/stockfish.js', document.baseURI).href;
    const attempts: (() => Promise<Worker>)[] = [
      async () => new Worker(url),
      async () => new Worker(URL.createObjectURL(new Blob([await (await fetch(url)).text()], { type: 'text/javascript' }))),
    ];
    for (const make of attempts) {
      try {
        const w = await make();
        const ok = await new Promise<boolean>((res) => {
          const t = setTimeout(() => res(false), 12000);
          w.onmessage = (e) => { if (String(e.data).startsWith('uciok')) { clearTimeout(t); res(true); } };
          w.onerror = () => { clearTimeout(t); res(false); };
          w.postMessage('uci');
        });
        if (ok) {
          this.w = w;
          w.onmessage = (e) => this.lines?.(String(e.data));
          w.postMessage('setoption name Hash value 32');
          w.postMessage('setoption name Contempt value 0');
          w.postMessage('isready');
          return true;
        }
        w.terminate();
      } catch { /* try the next way in */ }
    }
    return false;
  }

  go(fen: string, opts: { skill: number; depth?: number; movetime: number; multipv?: number }): Promise<{ lines: Evaluation[]; best: string | null }> {
    const black = fen.split(' ')[1] === 'b' ? -1 : 1;
    const found: Evaluation[] = [];
    return new Promise((res) => {
      this.lines = (l) => {
        if (l.startsWith('info ') && l.includes(' pv ')) {
          if (/ (lower|upper)bound /.test(l)) return;
          const g = (re: RegExp) => re.exec(l)?.[1];
          const k = Number(g(/ multipv (\d+)/) ?? 1) - 1;
          const mate = g(/ score mate (-?\d+)/), cp = g(/ score cp (-?\d+)/);
          const pv = (g(/ pv (.+)$/) ?? '').trim().split(' ');
          found[k] = {
            cp: mate !== undefined ? black * Math.sign(Number(mate) || -1) * (MATE - Math.abs(Number(mate))) : black * Number(cp),
            mate: mate !== undefined ? black * Number(mate) : undefined,
            best: pv[0], pv, depth: Number(g(/ depth (\d+)/)),
          };
        } else if (l.startsWith('bestmove')) {
          this.lines = null;
          const b = l.split(' ')[1];
          res({ lines: found.filter(Boolean), best: !b || b === '(none)' ? null : b });
        }
      };
      this.w.postMessage(`setoption name Skill Level value ${opts.skill}`);
      this.w.postMessage(`setoption name MultiPV value ${opts.multipv ?? 1}`);
      this.w.postMessage(`position fen ${fen}`);
      this.w.postMessage(`go ${opts.depth ? `depth ${opts.depth} ` : ''}movetime ${opts.movetime}`);
    });
  }
}

/** The only thing the rest of the app talks to. Requests are serialised so workers never overlap. */
export class EngineService {
  private sf: Stockfish | null = null;
  private fallback = new SimpleWorker(() => new FallbackWorker());
  private draughts = new SimpleWorker(() => new CheckersWorker());
  private tail: Promise<unknown> = Promise.resolve();
  private cache = new Map<string, Evaluation>();
  chessEngine: 'starting' | 'stockfish' | 'built-in' = 'starting';
  onStatus?: () => void;

  private queue<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.tail.then(fn, fn);
    this.tail = run.catch(() => undefined);
    return run;
  }

  async startChess(): Promise<boolean> {
    if (!this.sf) {
      this.sf = new Stockfish();
      this.sf.ready.then((ok) => { this.chessEngine = ok ? 'stockfish' : 'built-in'; this.onStatus?.(); });
    }
    return this.sf.ready;
  }

  /** `stale` lets the caller drop a request that is no longer wanted by the time its turn comes. */
  evaluate(kind: GameKind, position: string, stale: () => boolean = () => false): Promise<Evaluation | null> {
    const hit = this.cache.get(position);
    if (hit) return Promise.resolve(hit);
    return this.queue(async () => {
      if (stale()) return null;
      let e: Evaluation;
      if (kind === 'chess') {
        if (await this.startChess()) {
          const r = await this.sf!.go(position, { skill: 20, depth: 15, movetime: 420 });
          if (!r.lines[0]) return null;
          e = r.lines[0];
        } else e = await this.fallback.ask(position, 3, 500, 0);
      } else e = await this.draughts.ask(position, 14, 320, 0);
      if (this.cache.size > 900) this.cache.clear();
      this.cache.set(position, e);
      return e;
    });
  }

  bestMove(kind: GameKind, position: string, level: number): Promise<string | null> {
    const L = LEVELS[level];
    return this.queue(async () => {
      if (kind !== 'chess') {
        const { depth, ms, noise } = L.checkers;
        return (await this.draughts.ask(position, depth, ms, noise)).best;
      }
      if (!(await this.startChess())) return (await this.fallback.ask(position, Math.min(4, 1 + (level >> 1)), 300 + level * 250, L.chess.soft ? L.chess.soft / 2 : 0)).best;
      const { soft, ...go } = L.chess;
      if (!soft) return (await this.sf!.go(position, go)).best;
      // Gentle levels weigh several candidates instead of always finding the sharpest one.
      const { lines, best } = await this.sf!.go(position, { ...go, skill: 20, multipv: 7 });
      const sign = position.split(' ')[1] === 'b' ? -1 : 1;
      const top = Math.max(...lines.map((l) => l.cp * sign));
      const w = lines.map((l) => Math.exp((Math.max(-1500, l.cp * sign - top)) / soft));
      let r = Math.random() * w.reduce((a, b) => a + b, 0);
      for (let i = 0; i < lines.length; i++) if ((r -= w[i]) <= 0) return lines[i].best;
      return best;
    });
  }
}
