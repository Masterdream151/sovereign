import * as THREE from 'three';
import type { Sq } from '../rules/types';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { moulding } from './geometry';
import type { SetMaterials } from './sets';

export const TABLE_Y = -0.62;
const RIM = 0.66;

/** Geometry of the playing surface for an n x n board. World y = 0 is the top of the squares. */
export class BoardModel {
  readonly group = new THREE.Group();
  readonly cell: number;
  readonly half: number;
  /** half-width of the whole board including its frame */
  readonly outer: number;
  private meshes: Partial<Record<'light' | 'dark' | 'bed' | 'frame' | 'inlay', THREE.Mesh>> = {};

  constructor(readonly n: number, private numbered: boolean) {
    this.cell = n === 10 ? 0.84 : 1;
    this.half = (n * this.cell) / 2;
    this.outer = this.half + RIM;
  }

  pos(s: Sq, y = 0): THREE.Vector3 {
    const c = this.cell, m = (this.n - 1) / 2;
    return new THREE.Vector3((s.f - m) * c, y, (m - s.r) * c);
  }
  at(x: number, z: number): Sq | null {
    const f = Math.floor(x / this.cell + this.n / 2), r = Math.floor(this.n / 2 - z / this.cell);
    return f >= 0 && r >= 0 && f < this.n && r < this.n ? { f, r } : null;
  }

  private squares(dark: boolean, gap: number): THREE.BufferGeometry {
    const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
    let k = 0;
    const rnd = (a: number) => { const s = Math.sin(a * 127.1 + (dark ? 31.7 : 11.3)) * 43758.5453; return s - Math.floor(s); };
    for (let f = 0; f < this.n; f++) for (let r = 0; r < this.n; r++) {
      if (((f + r) % 2 === 0) !== dark) continue;
      const c = this.pos({ f, r }), h = (this.cell - gap) / 2, b = 0.009;
      const span = 0.3, u0 = rnd(k) * (1 - span), v0 = rnd(k + 91) * (1 - span), turn = dark ? 0 : rnd(k + 7) > 0.5 ? 1 : 0;
      const base = pos.length / 3;
      const put = (x: number, y: number, z: number, nx: number, ny: number, nz: number) => {
        pos.push(c.x + x, y, c.z + z); nor.push(nx, ny, nz);
        const a = ((x / h + 1) / 2) * span, e = ((z / h + 1) / 2) * span;
        uv.push(u0 + (turn ? e : a), v0 + (turn ? a : e));
      };
      const q = h - b;
      put(-q, 0, -q, 0, 1, 0); put(q, 0, -q, 0, 1, 0); put(q, 0, q, 0, 1, 0); put(-q, 0, q, 0, 1, 0);
      idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
      const s = Math.SQRT1_2;
      for (const [ax, az, bx, bz, nx, nz] of [[-1, 1, 1, 1, 0, 1], [1, 1, 1, -1, 1, 0], [1, -1, -1, -1, 0, -1], [-1, -1, -1, 1, -1, 0]]) {
        const o = pos.length / 3;
        put(ax * q, 0, az * q, nx * s, s, nz * s); put(bx * q, 0, bz * q, nx * s, s, nz * s);
        put(bx * h, -b, bz * h, nx * s, s, nz * s); put(ax * h, -b, az * h, nx * s, s, nz * s);
        idx.push(o, o + 2, o + 1, o, o + 3, o + 2);
      }
      k++;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    return g;
  }

  /** Metal inlay: stringing, corner ornaments, coordinates or square numbers, cut from one sheet. */
  private inlayMask(coords: boolean): THREE.Texture {
    const S = 2048, c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d')!;
    const u = S / (this.outer * 2), X = (v: number) => S / 2 + v * u;
    g.fillStyle = '#000'; g.fillRect(0, 0, S, S);
    g.strokeStyle = '#fff'; g.fillStyle = '#fff';
    const box = (h: number, w: number) => { g.lineWidth = w * u; g.strokeRect(X(-h), X(-h), h * 2 * u, h * 2 * u); };
    box(this.half + 0.045, 0.036); box(this.half + 0.1, 0.011); box(this.outer - 0.075, 0.014);
    // corner ornaments
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const m = this.half + RIM * 0.56;
      g.save(); g.translate(X(sx * m), X(sz * m)); g.rotate(Math.PI / 4);
      const a = 0.085 * u; g.fillRect(-a, -a, a * 2, a * 2); g.fillStyle = '#000'; g.fillRect(-a * 0.62, -a * 0.62, a * 1.24, a * 1.24);
      g.fillStyle = '#fff'; g.fillRect(-a * 0.3, -a * 0.3, a * 0.6, a * 0.6); g.restore();
    }
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const label = (t: string, x: number, z: number, turn: number, size: number, alpha = 1) => {
      g.save(); g.translate(X(x), X(z)); g.rotate(turn); g.globalAlpha = alpha;
      g.font = `400 ${size * u}px "Marcellus", Georgia, serif`; g.fillText(t, 0, 0.02 * u); g.restore();
    };
    if (coords) {
      const m = this.half + RIM * 0.54, k = this.cell;
      if (!this.numbered) for (let i = 0; i < this.n; i++) {
        const v = (i - (this.n - 1) / 2) * k, file = String.fromCharCode(97 + i), rank = String(this.n - i);
        label(file, v, m, 0, 0.3); label(file, v, -m, Math.PI, 0.3);
        label(rank, -m, v, 0, 0.3); label(rank, m, v, Math.PI, 0.3);
      } else {
        let q = 1;
        for (let row = 0; row < this.n; row++) for (let col = 0; col < this.n; col++) if ((row + col) % 2 === 1) {
          const x = (col - (this.n - 1) / 2) * k, z = (row - (this.n - 1) / 2) * k;
          label(String(q++), x - k * 0.33, z - k * 0.35, 0, 0.15, 0.95);
        }
      }
    }
    const t = new THREE.CanvasTexture(c);
    t.anisotropy = 8;
    return t;
  }

  build(m: SetMaterials, coords: boolean) {
    this.clear();
    const add = (k: keyof typeof this.meshes, geo: THREE.BufferGeometry, mat: THREE.Material, cast = false) => {
      const x = new THREE.Mesh(geo, mat); x.receiveShadow = true; x.castShadow = cast; this.meshes[k] = x; this.group.add(x);
    };
    add('light', this.squares(false, m.gap), m.light);
    add('dark', this.squares(true, m.gap), m.dark);
    const bed = new THREE.PlaneGeometry(this.half * 2, this.half * 2); bed.rotateX(-Math.PI / 2); bed.translate(0, -0.012, 0);
    add('bed', bed, m.bed);
    // frame: flat rim, then an ogee edge down to a plinth
    const o = this.outer, y0 = TABLE_Y;
    const edge: [number, number][] = [[-0.05, 0], [-0.014, -0.004], [0, -0.018], [0.004, -0.05], [0.004, -0.15], [0.018, -0.165], [0.05, -0.17], [0.062, -0.185]];
    for (let i = 1; i <= 8; i++) { const t = i / 8; edge.push([0.062 - 0.1 * Math.sin(t * Math.PI * 0.5) * (1 - t * 0.35), -0.185 - 0.21 * t]); }
    edge.push([0.03, -0.41], [0.075, -0.42], [0.09, -0.435], [0.09, y0 + 0.02], [0.08, y0]);
    const side = moulding(o, o, 0.05, edge, false);
    const top = new THREE.PlaneGeometry(o * 2 - 0.08, o * 2 - 0.08); top.rotateX(-Math.PI / 2); top.translate(0, -0.0145, 0);
    const uv = top.getAttribute('uv'); for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 1.6, uv.getY(i) * 1.6);
    // The rim surface sits level with the squares; only its border is visible.
    const rim = this.rimTop(o);
    add('frame', mergeGeometries([side, rim])!, m.frame, true);
    top.dispose();
    const plate = new THREE.PlaneGeometry(o * 2, o * 2); plate.rotateX(-Math.PI / 2); plate.translate(0, 0.0012, 0);
    const mat = m.inlay.clone(); mat.alphaMap = this.inlayMask(coords); mat.transparent = true; mat.depthWrite = false; mat.polygonOffset = true; mat.polygonOffsetFactor = -0.5; mat.polygonOffsetUnits = -2;
    add('inlay', plate, mat);
    this.meshes.inlay!.renderOrder = 1;
  }

  private rimTop(o: number): THREE.BufferGeometry {
    const h = this.half, e = o - 0.05, pos: number[] = [], uv: number[] = [], idx: number[] = [], nor: number[] = [];
    // four mitred boards, grain running along each
    for (const [ux, uz, vx, vz] of [[1, 0, 0, 1], [0, 1, -1, 0], [-1, 0, 0, -1], [0, -1, 1, 0]]) {
      const b = pos.length / 3;
      for (const [s, d] of [[-h, h], [h, h], [e, e], [-e, e]]) {
        pos.push(ux * s + vx * d, 0, uz * s + vz * d); nor.push(0, 1, 0); uv.push((d - h) * 0.3 + (ux + uz * 2) * 0.13, s * 0.1);
      }
      idx.push(b, b + 3, b + 2, b, b + 2, b + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    return g;
  }

  clear() {
    for (const x of Object.values(this.meshes)) { x!.geometry.dispose(); this.group.remove(x!); }
    const i = this.meshes.inlay?.material as THREE.MeshStandardMaterial | undefined;
    i?.alphaMap?.dispose(); i?.dispose();
    this.meshes = {};
  }
}

/** The Captured Archive: two felt-lined trays, beside the board on wide screens, before and behind it on tall ones. */
export class Trays {
  readonly group = new THREE.Group();
  static readonly W = 0.98;
  tall = false;
  private parts: THREE.Object3D[] = [];
  constructor(private board: BoardModel) {}
  get reach() { return this.board.outer + 0.34 + Trays.W * 2 + 0.12; }
  private centre(k: 1 | -1) { const d = (this.board.outer + 0.34 + Trays.W) * k; return this.tall ? new THREE.Vector3(0, 0, d) : new THREE.Vector3(d, 0, 0); }

  build(m: SetMaterials, tall: boolean) {
    this.clear(); this.tall = tall;
    const L = this.board.half + 0.3, W = Trays.W, y = TABLE_Y;
    for (const k of [1, -1] as const) {
      const g = new THREE.Group();
      const lip: [number, number][] = [[-0.13, y + 0.1], [-0.128, y + 0.25], [-0.115, y + 0.268], [-0.03, y + 0.268], [-0.008, y + 0.255], [0, y + 0.23], [0.01, y + 0.08], [0.045, y + 0.05], [0.05, y]];
      const wall = new THREE.Mesh(moulding(W, L, 0.14, lip, false), m.frame);
      const felt = new THREE.Mesh(new THREE.PlaneGeometry(W * 2 - 0.24, L * 2 - 0.24), m.felt);
      felt.rotation.x = -Math.PI / 2; felt.position.y = y + 0.105;
      const line = new THREE.Mesh(moulding(W, L, 0.13, [[-0.083, y + 0.2705], [-0.063, y + 0.2705]], false), m.inlay);
      wall.castShadow = wall.receiveShadow = felt.receiveShadow = line.receiveShadow = true;
      g.add(wall, felt, line);
      g.position.copy(this.centre(k));
      if (tall) g.rotation.y = Math.PI / 2;
      this.parts.push(g); this.group.add(g);
    }
  }

  /** Resting place for the i-th captured piece. `row` 0 is nearer the board. */
  slot(k: 1 | -1, row: number, col: number, cols: number, level = 0, levelH = 0): THREE.Vector3 {
    const L = this.board.half - 0.12, c = this.centre(k);
    const along = cols > 1 ? ((col / (cols - 1)) * 2 - 1) * L : 0;
    const across = (row === 0 ? -1 : 1) * 0.42 * k;
    const y = TABLE_Y + 0.108 + level * levelH;
    return this.tall ? new THREE.Vector3(along, y, c.z + across) : new THREE.Vector3(c.x + across, y, -along);
  }

  clear() {
    for (const p of this.parts) { p.traverse((o) => (o as THREE.Mesh).geometry?.dispose()); this.group.remove(p); }
    this.parts = [];
  }
}
