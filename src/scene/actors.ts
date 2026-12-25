import * as THREE from 'three';
import type { PieceState, PieceType, Ply, Side, Snapshot, Sq } from '../rules/types';
import { Animator, ease, lerp, step } from './anim';
import { BoardModel, TABLE_Y, Trays } from './board';
import { DISC, shape, type PieceStyle, type ShapeKey } from './pieces';
import { blobTexture } from './textures';
import type { SetMaterials } from './sets';

export type Cue = (kind: 'move' | 'capture' | 'tray' | 'crown' | 'castle', weight: number) => void;

class Actor {
  readonly root = new THREE.Group();
  /** receives squash, tilt and yaw */
  readonly tilt = new THREE.Group();
  readonly blob: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  body!: THREE.Mesh; trim: THREE.Mesh | null = null;
  crown: THREE.Group | null = null;
  type!: PieceType;
  yaw: number;
  constructor(readonly id: number, readonly side: Side, private yard: Company, blob: THREE.Texture) {
    this.root.add(this.tilt);
    this.blob = new THREE.Mesh(yard.blobGeo, new THREE.MeshBasicMaterial({ map: blob, transparent: true, depthWrite: false, opacity: 0.5, color: '#000' }));
    this.blob.renderOrder = 2;
    yard.blobs.add(this.blob);
    const s = Math.sin(id * 91.7) * 43758.5; this.yaw = (s - Math.floor(s) - 0.5) * 0.14;
  }
  dress(type: PieceType) {
    const y = this.yard, S = shape(y.style, type, y.segs);
    this.type = type;
    if (!this.body) { this.body = new THREE.Mesh(); this.body.castShadow = this.body.receiveShadow = true; this.tilt.add(this.body); }
    this.body.geometry = S.body; this.body.material = y.mats.piece[this.side];
    if (S.trim) {
      if (!this.trim) { this.trim = new THREE.Mesh(); this.trim.castShadow = this.trim.receiveShadow = true; this.tilt.add(this.trim); }
      this.trim.geometry = S.trim; this.trim.material = y.mats.trim[this.side]; this.trim.visible = true;
    } else if (this.trim) this.trim.visible = false;
    const k = y.board.cell * 1.0;
    this.root.scale.setScalar(k * this.size);
    let turn = this.yaw;
    if (type === 'n') turn += (this.side === 'w' ? Math.PI / 2 : -Math.PI / 2) + (this.flank ? 0.95 : -0.95) * (this.side === 'w' ? 1 : -1);
    else if (type === 'b') turn += this.side === 'w' ? -0.6 : Math.PI - 0.6;
    else if (type === 'man' || type === 'king') turn = this.yaw * 8;
    this.tilt.rotation.y = turn;
    const b = S.radius * k * this.size * 2.95; this.blob.scale.set(b, 1, b);
    if (type === 'king') { if (!this.crown) this.addCrown(); } else this.dropCrown();
    if (this.crown) this.crown.children.forEach((c, i) => { const C = shape(y.style, 'crown', y.segs); (c as THREE.Mesh).geometry = i ? C.trim! : C.body; (c as THREE.Mesh).material = i ? y.mats.trim[this.side] : y.mats.piece[this.side]; });
  }
  flank = false;
  size = 1;
  addCrown() {
    const y = this.yard, C = shape(y.style, 'crown', y.segs), g = new THREE.Group();
    const a = new THREE.Mesh(C.body, y.mats.piece[this.side]), b = new THREE.Mesh(C.trim!, y.mats.trim[this.side]);
    for (const m of [a, b]) m.castShadow = m.receiveShadow = true;
    g.add(a, b); g.position.y = DISC.h - 0.006;
    // the emblem reads upright for whoever owns the piece
    g.rotation.y = -this.tilt.rotation.y + (this.side === 'w' ? 0 : Math.PI);
    this.crown = g; this.tilt.add(g);
    return g;
  }
  dropCrown() { if (this.crown) { this.tilt.remove(this.crown); this.crown = null; } }
  ground(y0: number) {
    const p = this.root.position, h = Math.max(0, p.y - y0);
    this.blob.position.set(p.x + h * 0.12, y0 + 0.003, p.z + h * 0.1);
    this.blob.material.opacity = 0.62 * Math.exp(-h * 2.1);
  }
  dispose() { this.yard.blobs.remove(this.blob); this.blob.material.dispose(); this.root.removeFromParent(); }
}

/** Every piece in the room: where it stands, and how it travels. Knows nothing about rules. */
export class Company {
  readonly group = new THREE.Group();
  readonly blobs = new THREE.Group();
  readonly ghosts = new THREE.Group();
  readonly blobGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  private blobTex = blobTexture();
  private actors = new Map<number, Actor>();
  private snap: Snapshot = [];
  private epoch = 0;
  constructor(private anim: Animator, public board: BoardModel, public trays: Trays, public mats: SetMaterials, public style: PieceStyle, public segs: number, public cue: Cue) {}

  private boardY(a: PieceState) { return a.at ? 0 : TABLE_Y + 0.108; }

  /** Pawns and officers keep separate rows; draughtsmen stack in twos on the larger board. */
  private restOf(p: PieceState, snap: Snapshot): THREE.Vector3 {
    if (p.at) return this.board.pos(p.at);
    const tray: 1 | -1 = p.side === 'b' ? 1 : -1;
    const mates = snap.filter((q) => !q.at && q.side === p.side).sort((a, b) => (a.taken ?? 0) - (b.taken ?? 0));
    if (p.type === 'man' || p.type === 'king') {
      const big = this.board.n === 10, cols = big ? 5 : 6, i = mates.indexOf(p);
      const per = cols * 2, lvl = Math.floor(i / per), j = i % per;
      return this.trays.slot(tray, j < cols ? 0 : 1, j % cols, cols, lvl, DISC.h * this.board.cell * 0.94);
    }
    const pawn = p.type === 'p', i = mates.filter((q) => (q.type === 'p') === pawn).indexOf(p);
    let row = pawn ? 1 : 0, col = i;
    if (i > 7) { row = 1 - row; col = 15 - i; }
    return this.trays.slot(tray, row, col, 8);
  }
  private sizeOf(p: PieceState) { return p.at ? 1 : p.type === 'man' || p.type === 'king' ? 0.94 : 0.8; }

  /** Puts the company in a position without animation. */
  place(snap: Snapshot) {
    this.calm();
    this.snap = snap;
    const ids = new Set(snap.map((p) => p.id));
    for (const [id, a] of this.actors) if (!ids.has(id)) { a.dispose(); this.actors.delete(id); }
    for (const p of snap) {
      let a = this.actors.get(p.id);
      if (!a || a.side !== p.side) {
        a?.dispose();
        a = new Actor(p.id, p.side, this, this.blobTex);
        a.flank = !!p.at && p.at.f < this.board.n / 2;
        this.actors.set(p.id, a); this.group.add(a.root);
      }
      a.size = this.sizeOf(p);
      a.dress(p.type);
      a.root.position.copy(this.restOf(p, snap));
      a.tilt.scale.setScalar(1); a.tilt.rotation.x = a.tilt.rotation.z = 0;
      a.root.visible = true;
      a.ground(this.boardY(p));
    }
  }
  /** Restyles everyone after a set or quality change. */
  redress() { for (const p of this.snap) this.actors.get(p.id)?.dress(p.type); this.place(this.snap); }

  private act(ms: number, run: (t: number) => void, o: { delay?: number } = {}) { return this.anim.tween(ms, run, { ...o, tag: 'act' }); }
  /** Stops all choreography at once and straightens everyone up, wherever they are. */
  private calm(): number {
    const mine = ++this.epoch;
    this.anim.cancel('act');
    for (const a of this.actors.values()) {
      a.tilt.scale.setScalar(1); a.tilt.rotation.x = 0;
      if (Math.abs(a.tilt.rotation.z) < 0.5) a.tilt.rotation.z = 0; // a toppled king is helped up separately
      if (a.crown) { a.crown.scale.setScalar(1); a.crown.rotation.z = 0; a.crown.position.set(0, DISC.h - 0.006, 0); }
    }
    return mine;
  }
  private squash(a: Actor, amount = 0.055) {
    return this.act(240, (t) => {
      const w = Math.exp(-4.2 * t) * Math.cos(t * 11) * (1 - t);
      a.tilt.scale.set(1 + amount * 0.55 * w, 1 - amount * w, 1 + amount * 0.55 * w);
    });
  }

  /** Lift, glide along a spline, settle. */
  private async travel(a: Actor, to: THREE.Vector3, o: { ms: number; lift: number; hop?: boolean; delay?: number; size?: number; ground?: number; spin?: number; quiet?: boolean }) {
    const mine = this.epoch, from = a.root.position.clone(), d = from.distanceTo(to);
    if (d < 1e-3 && a.size === (o.size ?? a.size)) return;
    const s0 = a.size, s1 = o.size ?? s0, cell = this.board.cell;
    const dir = new THREE.Vector3().subVectors(to, from).setY(0).normalize(), side = new THREE.Vector3(-dir.z, 0, dir.x).multiplyScalar(Math.min(0.12, d * 0.02) * (a.id % 2 ? 1 : -1));
    const path = new THREE.CatmullRomCurve3([from, from.clone().lerp(to, 0.32).add(side), from.clone().lerp(to, 0.72).addScaledVector(side, 0.6), to], false, 'catmullrom', 0.5);
    const lean = Math.min(0.1, 0.03 + d * 0.012), yaw = a.tilt.rotation.y;
    const g0 = from.y < -0.1 ? TABLE_Y + 0.108 : 0, g1 = o.ground ?? 0;
    await this.act(o.ms, (t) => {
      const u = o.hop ? ease.soft(t) : ease.inOut(step(0.06, 0.94, t));
      path.getPoint(u, a.root.position);
      const h = o.hop ? Math.pow(Math.sin(Math.PI * t), 0.85) : step(0, 0.24, t) * (1 - step(0.74, 1, t));
      a.root.position.y = lerp(from.y, to.y, u) + h * o.lift;
      a.size = lerp(s0, s1, u); a.root.scale.setScalar(cell * a.size);
      const k = Math.sin(Math.PI * t) * lean;
      a.tilt.rotation.x = dir.z * k; a.tilt.rotation.z = -dir.x * k;
      if (o.spin) a.tilt.rotation.y = yaw + o.spin * u;
      a.ground(u < 0.5 ? g0 : g1);
    }, { delay: o.delay });
    if (mine !== this.epoch) return;
    a.tilt.rotation.x = a.tilt.rotation.z = 0;
    if (!o.quiet) void this.squash(a);
  }

  private async toTray(p: PieceState, snap: Snapshot, delay: number) {
    const a = this.actors.get(p.id)!, mine = this.epoch;
    const rest = this.restOf(p, snap);
    await this.travel(a, rest, { ms: 860, lift: 1.55, hop: true, delay, size: this.sizeOf(p), ground: TABLE_Y + 0.108, spin: 0.7 });
    if (mine === this.epoch) this.cue('tray', 0.5);
  }

  /** A second disc drifts in above the man, then the last stretch snaps shut like a magnet. */
  private async coronation(a: Actor) {
    const mine = this.epoch, off = () => mine !== this.epoch;
    a.type = 'king';
    const g = a.addCrown(), rest = g.position.y, inv = 1 / a.root.scale.x;
    g.scale.setScalar(0.001);
    await this.act(620, (t) => {
      const e = ease.out(t);
      g.scale.setScalar(Math.max(0.001, e)); g.position.y = rest + (1.25 - 0.95 * ease.soft(t)) * inv; g.position.x = (1 - e) * 1.1; g.rotation.z = (1 - e) * -0.5;
    });
    if (off()) return;
    await this.act(150, (t) => { g.position.y = rest + 0.3 * inv * (1 - t * t * t * t); });
    if (off()) return;
    this.cue('crown', 1);
    void this.squash(a, 0.1);
    await this.act(180, (t) => { g.position.y = rest + 0.022 * Math.sin(t * Math.PI) * (1 - t); });
  }

  /** Performs one move with full ceremony and leaves the company standing in `after`. */
  async perform(ply: Ply, after: Snapshot): Promise<void> {
    const mine = this.calm(), off = () => mine !== this.epoch;
    const a = this.actors.get(ply.pieceId);
    if (!a) { this.place(after); return; }
    this.snap = after;
    const byId = (id: number) => after.find((p) => p.id === id)!;
    const draughts = ply.path.length > 2 || a.type === 'man' || a.type === 'king';
    const jobs: Promise<unknown>[] = [];

    if (ply.escort) {
      const rook = this.actors.get(ply.escort.id)!;
      jobs.push(this.travel(rook, this.board.pos(ply.escort.to), { ms: 620, lift: 1.9, hop: true, delay: 330 }).then(() => { if (!off()) this.cue('castle', 0.9); }));
    }
    for (let leg = 0; leg < ply.path.length - 1; leg++) {
      const to = this.board.pos(ply.path[leg + 1]), d = a.root.position.distanceTo(to) / this.board.cell;
      const falls = ply.captures.filter((c) => c.leg === leg);
      const hop = a.type === 'n' || (draughts && falls.length > 0);
      const ms = hop ? 520 + d * 34 : 430 + Math.min(420, d * 62);
      for (const c of falls) jobs.push(this.toTray(byId(c.id), after, draughts ? ms * 0.5 : ms * 0.34));
      await this.travel(a, to, { ms, lift: hop ? (draughts ? 0.72 : 1.5) : draughts ? 0.16 : 0.34, hop });
      if (off()) return;
      this.cue(falls.length ? 'capture' : 'move', weight(a.type));
    }
    if (ply.promoted === 'king') await this.coronation(a);
    else if (ply.promoted) {
      await this.act(170, (t) => a.tilt.scale.set(1 - 0.5 * t, 1 - 0.85 * t, 1 - 0.5 * t));
      if (off()) return;
      a.dress(ply.promoted); this.cue('crown', 1);
      await this.act(420, (t) => { const e = 1 + 0.12 * Math.sin(t * Math.PI) * (1 - t); a.tilt.scale.setScalar(ease.out(t) * e); });
    }
    await Promise.all(jobs);
    if (mine === this.epoch) this.settle(after);
  }

  /** Glides from wherever everyone stands to any other position, forwards or backwards. */
  async moveTo(snap: Snapshot, ms = 460): Promise<void> {
    const mine = this.calm();
    this.snap = snap;
    if (snap.length !== this.actors.size || snap.some((p) => this.actors.get(p.id)?.side !== p.side)) { this.place(snap); return; }
    let heard = false;
    await Promise.all(snap.map(async (p) => {
      const a = this.actors.get(p.id)!, rest = this.restOf(p, snap), d = a.root.position.distanceTo(rest);
      if (a.type !== p.type) a.dress(p.type);
      if (Math.abs(a.tilt.rotation.z) > 0.01) { const z = a.tilt.rotation.z; void this.anim.tween(420, (t) => (a.tilt.rotation.z = z * (1 - t)), { ease: ease.soft }); }
      if (d < 0.01) { a.size = this.sizeOf(p); a.root.scale.setScalar(this.board.cell * a.size); return; }
      const far = a.root.position.y < -0.1 !== rest.y < -0.1;
      await this.travel(a, rest, { ms: ms + Math.min(240, d * 22), lift: far ? 1.3 : a.type === 'n' ? 1.1 : 0.34, hop: far || a.type === 'n', size: this.sizeOf(p), ground: this.boardY(p), quiet: true });
      if (!heard) { heard = true; this.cue('move', 0.6); }
    }));
    if (mine === this.epoch) this.settle(snap);
  }
  /** Removes any rounding left over from animation. */
  private settle(snap: Snapshot) {
    for (const p of snap) {
      const a = this.actors.get(p.id);
      if (!a) continue;
      if (a.type !== p.type) a.dress(p.type);
      a.root.position.copy(this.restOf(p, snap)); a.size = this.sizeOf(p); a.root.scale.setScalar(this.board.cell * a.size);
      a.ground(this.boardY(p));
    }
  }

  private held: Actor | null = null;
  /** Raises or lowers the selected piece slightly. */
  hold(id: number | null) {
    const drop = this.held; this.held = null;
    if (drop && drop.id !== id) { const y = drop.root.position.y; if (y > 0 && y < 0.3) void this.anim.tween(150, (t) => { if (this.held !== drop) { drop.root.position.y = y * (1 - t); drop.ground(0); } }, { ease: ease.soft, fixed: true }); }
    if (id === null) return;
    const a = this.actors.get(id); if (!a) return;
    this.held = a; const y = a.root.position.y;
    void this.anim.tween(170, (t) => { if (this.held === a) { a.root.position.y = lerp(y, 0.11, t); a.ground(0); } }, { ease: ease.out, fixed: true });
  }
  drag(id: number, x: number, z: number) { const a = this.actors.get(id); if (!a) return; this.held = null; a.root.position.set(x, 0.42, z); a.ground(0); }
  /** Returns a dragged piece to its square. */
  release(id: number) {
    const a = this.actors.get(id), p = this.snap.find((q) => q.id === id);
    if (a && p) void this.travel(a, this.restOf(p, this.snap), { ms: 220, lift: 0.1, quiet: true });
  }
  shake(id: number) {
    const a = this.actors.get(id); if (!a) return;
    const x = a.root.position.x; void this.anim.tween(260, (t) => { a.root.position.x = x + Math.sin(t * 22) * 0.05 * (1 - t); }, { fixed: true });
  }

  /** The king lies down when mated. */
  topple(id: number) {
    const a = this.actors.get(id); if (!a) return;
    void this.anim.tween(900, (t) => { const e = t < 0.7 ? Math.pow(t / 0.7, 2.2) : 1 - 0.05 * Math.sin(((t - 0.7) / 0.3) * Math.PI); a.tilt.rotation.z = e * 1.36; a.root.position.y = 0.3 * Math.sin(e * 1.36) * this.board.cell; }, { delay: 420 }).then(() => this.cue('tray', 1));
  }

  /** Every piece the ray passes through. `off` is how far from the piece's axis it passes: 0 dead centre, 1 at the edge. */
  pick(ray: THREE.Ray): { piece: PieceState; near: number; off: number }[] {
    const out: { piece: PieceState; near: number; off: number }[] = [];
    for (const p of this.snap) {
      if (!p.at) continue;
      const S = shape(this.style, p.type, this.segs), c = this.board.pos(p.at), k = this.board.cell;
      const r = S.radius * k * 0.95, h = S.height * k * (p.type === 'king' ? 2 : 1);
      // ray against an upright cylinder
      const ox = ray.origin.x - c.x, oz = ray.origin.z - c.z, dx = ray.direction.x, dz = ray.direction.z;
      const A = dx * dx + dz * dz, B = ox * dx + oz * dz, D = B * B - A * (ox * ox + oz * oz - r * r);
      if (D < 0 || A < 1e-9) continue;
      const q = Math.sqrt(D), t0 = (-B - q) / A, t1 = (-B + q) / A;
      const y0 = ray.origin.y + ray.direction.y * t0, y1 = ray.origin.y + ray.direction.y * t1;
      if (Math.max(y0, y1) < 0 || Math.min(y0, y1) > h) continue;
      // height at which the ray crosses the axis, as an extra measure of a clean hit
      const mid = ray.origin.y + (ray.direction.y * -B) / A, over = Math.max(0, mid - h, -mid) / h;
      out.push({ piece: p, near: t0, off: Math.hypot(ox - (B / A) * dx, oz - (B / A) * dz) / r + over });
    }
    return out.sort((a, b) => a.near - b.near);
  }

  /** Translucent stand-in at a destination, used by the opening preview and hints. */
  ghost(ids: { id: number; to: Sq }[]) {
    this.clearGhosts();
    for (const { id, to } of ids) {
      const a = this.actors.get(id); if (!a) continue;
      const S = shape(this.style, a.type as ShapeKey, this.segs);
      const mat = new THREE.MeshPhysicalMaterial({ color: '#ffe3b0', emissive: '#d79a45', emissiveIntensity: 0.55, transparent: true, opacity: 0, roughness: 0.5, depthWrite: true });
      const m = new THREE.Mesh(S.body, mat);
      m.scale.setScalar(this.board.cell); m.rotation.y = a.tilt.rotation.y; m.position.copy(this.board.pos(to, 0.004)); m.renderOrder = 5;
      this.ghosts.add(m);
      void this.anim.tween(260, (t) => (mat.opacity = 0.42 * t), { fixed: true });
    }
  }
  clearGhosts() {
    for (const c of [...this.ghosts.children] as THREE.Mesh<THREE.BufferGeometry, THREE.MeshPhysicalMaterial>[]) {
      const o = c.material.opacity;
      void this.anim.tween(180, (t) => (c.material.opacity = o * (1 - t)), { fixed: true }).then(() => { this.ghosts.remove(c); c.material.dispose(); });
    }
  }
  dispose() { for (const a of this.actors.values()) a.dispose(); this.actors.clear(); this.ghosts.clear(); }
}

const weight = (t: PieceType) => ({ p: 0.55, n: 0.75, b: 0.75, r: 0.9, q: 1, k: 1, man: 0.7, king: 1 })[t];
