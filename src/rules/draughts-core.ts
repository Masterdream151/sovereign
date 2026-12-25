/**
 * Draughts move generation, shared by the rules engine and the search worker.
 *
 * Squares are 0-based indexes over the dark squares, row 0 being the top row as White sees the
 * board (PDN square 1). Cells hold 0 empty, 1 / 2 white man / king, -1 / -2 dark man / king.
 */
export interface Variant {
  id: 'american' | 'international';
  size: 8 | 10;
  squares: number;
  /** men may capture backwards */
  menCaptureBack: boolean;
  flyingKings: boolean;
  /** the longest capture must be taken */
  majority: boolean;
  first: 1 | -1;
}

export const AMERICAN: Variant = { id: 'american', size: 8, squares: 32, menCaptureBack: false, flyingKings: false, majority: false, first: -1 };
export const INTERNATIONAL: Variant = { id: 'international', size: 10, squares: 50, menCaptureBack: true, flyingKings: true, majority: true, first: 1 };

export interface DMove { path: number[]; caps: number[] }

export interface Topology { rays: number[][][]; row: Int8Array; col: Int8Array }

const cache = new Map<string, Topology>();
/** rays[sq][dir] lists the squares along each diagonal. Directions: 0 up-left, 1 up-right, 2 down-left, 3 down-right. */
export function topology(v: Variant): Topology {
  let t = cache.get(v.id);
  if (t) return t;
  const n = v.size, half = n / 2;
  const row = new Int8Array(v.squares), col = new Int8Array(v.squares);
  const index = (r: number, c: number) => (r < 0 || c < 0 || r >= n || c >= n ? -1 : r * half + (c >> 1));
  for (let i = 0; i < v.squares; i++) {
    row[i] = Math.floor(i / half);
    col[i] = (i % half) * 2 + (row[i] % 2 === 0 ? 1 : 0);
  }
  const D = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
  const rays = Array.from({ length: v.squares }, (_, i) =>
    D.map(([dr, dc]) => {
      const out: number[] = [];
      for (let r = row[i] + dr, c = col[i] + dc; index(r, c) >= 0; r += dr, c += dc) out.push(index(r, c));
      return out;
    }));
  t = { rays, row, col };
  cache.set(v.id, t);
  return t;
}

const ALL = [0, 1, 2, 3], UP = [0, 1], DOWN = [2, 3];

export function startBoard(v: Variant): Int8Array {
  const b = new Int8Array(v.squares);
  const men = (v.squares - v.size) / 2;
  for (let i = 0; i < men; i++) { b[i] = -1; b[v.squares - 1 - i] = 1; }
  return b;
}

export function generate(v: Variant, b: Int8Array, side: 1 | -1): DMove[] {
  const { rays, row } = topology(v);
  const caps: DMove[] = [];
  const crown = side === 1 ? 0 : v.size - 1;

  const extend = (sq: number, king: boolean, path: number[], taken: number[]) => {
    let grew = false;
    const dirs = king || v.menCaptureBack ? ALL : side === 1 ? UP : DOWN;
    for (const d of dirs) {
      const ray = rays[sq][d];
      let i = 0;
      if (king && v.flyingKings) while (i < ray.length && b[ray[i]] === 0) i++;
      const victim = ray[i];
      if (victim === undefined || b[victim] * side >= 0 || taken.includes(victim)) continue;
      for (let j = i + 1; j < ray.length && b[ray[j]] === 0; j++) {
        const land = ray[j];
        grew = true;
        const p = [...path, land], t = [...taken, victim];
        // American rules: a man that reaches the crown row stops there and is crowned.
        if (!king && !v.flyingKings && row[land] === crown) caps.push({ path: p, caps: t });
        else extend(land, king, p, t);
        if (!(king && v.flyingKings)) break;
      }
    }
    if (!grew && taken.length) caps.push({ path, caps: taken });
  };

  for (let sq = 0; sq < v.squares; sq++) {
    const c = b[sq];
    if (c * side <= 0) continue;
    b[sq] = 0; // the moving piece vacates its square and may pass over it again
    extend(sq, c === 2 * side, [sq], []);
    b[sq] = c;
  }
  if (caps.length) {
    if (!v.majority) return caps;
    let max = 0;
    for (const m of caps) if (m.caps.length > max) max = m.caps.length;
    return caps.filter((m) => m.caps.length === max);
  }

  const quiet: DMove[] = [];
  for (let sq = 0; sq < v.squares; sq++) {
    const c = b[sq];
    if (c * side <= 0) continue;
    const king = c === 2 * side;
    for (const d of king ? ALL : side === 1 ? UP : DOWN) {
      const ray = rays[sq][d];
      const reach = king && v.flyingKings ? ray.length : Math.min(1, ray.length);
      for (let i = 0; i < reach && b[ray[i]] === 0; i++) quiet.push({ path: [sq, ray[i]], caps: [] });
    }
  }
  return quiet;
}

/** Applies a move in place; returns what `unapply` needs. */
export function apply(v: Variant, b: Int8Array, m: DMove): number[] {
  const { row } = topology(v);
  const from = m.path[0], to = m.path[m.path.length - 1];
  const piece = b[from];
  const undo = [piece];
  b[from] = 0;
  for (const c of m.caps) { undo.push(b[c]); b[c] = 0; }
  const crown = piece > 0 ? 0 : v.size - 1;
  b[to] = (piece === 1 || piece === -1) && row[to] === crown ? piece * 2 : piece;
  return undo;
}

export function unapply(b: Int8Array, m: DMove, undo: number[]) {
  b[m.path[m.path.length - 1]] = 0;
  for (let i = 0; i < m.caps.length; i++) b[m.caps[i]] = undo[i + 1];
  b[m.path[0]] = undo[0];
}

const GLYPH: Record<string, string> = { '0': '.', '1': 'w', '2': 'W', '-1': 'b', '-2': 'B' };
export const encode = (v: Variant, b: Int8Array, side: 1 | -1) =>
  `${v.id}:${side === 1 ? 'w' : 'b'}:${Array.from(b, (c) => GLYPH[c]).join('')}`;

export function decode(s: string): { v: Variant; b: Int8Array; side: 1 | -1 } {
  const [id, turn, cells] = s.split(':');
  const back: Record<string, number> = { '.': 0, w: 1, W: 2, b: -1, B: -2 };
  return {
    v: id === 'american' ? AMERICAN : INTERNATIONAL,
    b: Int8Array.from(cells, (c) => back[c]),
    side: turn === 'w' ? 1 : -1,
  };
}

/** PDN-style text: 11-15 for a step, 22x15x8 for a chain. */
export const notate = (m: DMove) => m.path.map((s) => s + 1).join(m.caps.length ? 'x' : '-');
