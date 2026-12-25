import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Animator, ease, lerp } from './anim';

export type View = 'white' | 'black' | 'broadcast' | 'top';
/** azimuth measured from White's side, tilt from straight down */
const VIEWS: Record<View, { az: number; tilt: number }> = {
  white: { az: 0, tilt: 0.74 }, black: { az: Math.PI, tilt: 0.74 }, broadcast: { az: 0.62, tilt: 0.98 }, top: { az: 0, tilt: 0.02 },
};
export interface Insets { top: number; right: number; bottom: number; left: number }

export class CameraRig {
  readonly cam = new THREE.PerspectiveCamera(30, 1, 1, 190);
  readonly ctl: OrbitControls;
  view: View = 'white';
  /** true once the person has taken the camera themselves */
  free = false;
  insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
  private w = 1; private h = 1;
  private flying = false;
  /** extent that must stay in frame, set by the stage */
  extent = { x: 5, z: 5, h: 1.5, trayX: 7, trayZ: 5 };
  flipped = false;
  onWake: () => void = () => undefined;

  constructor(dom: HTMLElement, private anim: Animator) {
    this.ctl = new OrbitControls(this.cam, dom);
    Object.assign(this.ctl, { enableDamping: true, dampingFactor: 0.07, enablePan: false, rotateSpeed: 0.55, zoomSpeed: 0.7, minPolarAngle: 0.01, maxPolarAngle: 1.44, minDistance: 7, maxDistance: 72 });
    this.ctl.addEventListener('start', () => { this.free = true; this.anim.cancel('cam'); this.flying = false; this.onWake(); });
    this.ctl.addEventListener('change', () => this.onWake());
  }

  measureFor(w: number, h: number) { this.w = w; this.h = h; this.cam.aspect = w / h; }
  resize(w: number, h: number, insets: Insets) {
    this.w = w; this.h = h; this.insets = insets;
    this.cam.aspect = w / h;
    this.offset();
    if (!this.free && !this.flying) this.apply(this.solve(this.view));
    else this.cam.updateProjectionMatrix();
  }
  /** Shifts the picture so the board is centred in the part of the screen no panel covers. */
  private offset() {
    const i = this.insets, dx = (i.left - i.right) / 2, dy = (i.top - i.bottom) / 2;
    this.cam.setViewOffset(this.w, this.h, -dx, -dy, this.w, this.h);
  }

  /** Closest distance at which everything that matters fits the free area. */
  private solve(v: View): { az: number; tilt: number; dist: number; target: THREE.Vector3 } {
    let { az, tilt } = VIEWS[v];
    // tall screens look down a little more steeply, so the board fills the height
    if (this.extent.trayZ > this.extent.trayX) { if (v === 'broadcast') { az = 0.36; tilt = 0.86; } else if (v !== 'top') tilt = 0.55; }
    if (this.flipped && (v === 'top' || v === 'broadcast')) az += Math.PI;
    const i = this.insets, usable = { w: Math.max(120, this.w - i.left - i.right), h: Math.max(120, this.h - i.top - i.bottom) };
    const tan = Math.tan(THREE.MathUtils.degToRad(this.cam.fov / 2));
    const ty = tan * (usable.h / this.h) * 0.965, tx = tan * this.cam.aspect * (usable.w / this.w) * 0.965;
    const dir = new THREE.Vector3(Math.sin(az) * Math.sin(tilt), Math.cos(tilt), Math.cos(az) * Math.sin(tilt));
    const right = new THREE.Vector3(Math.cos(az), 0, -Math.sin(az)), up = new THREE.Vector3().crossVectors(dir, right);
    const e = this.extent, pts: THREE.Vector3[] = [];
    for (const sx of [1, -1]) for (const sz of [1, -1]) {
      pts.push(new THREE.Vector3(sx * e.x, 0, sz * e.z), new THREE.Vector3(sx * e.x * 0.86, e.h, sz * e.z * 0.86));
      pts.push(new THREE.Vector3(sx * e.trayX, -0.35, sz * e.trayZ));
    }
    const flat = new THREE.Vector3(-Math.sin(az), 0, -Math.cos(az)); // into the picture, along the table
    const target = new THREE.Vector3();
    let dist = 20;
    for (let k = 0, s = 0; k < 14; k++) {
      let hi = 0, lo = 0, wide = 0;
      for (const p of pts) {
        const q = p.clone().sub(target), z = q.dot(dir), y = q.dot(up), x = Math.abs(q.dot(right));
        hi = Math.max(hi, y / ty + z); lo = Math.max(lo, -y / ty + z); wide = Math.max(wide, x / tx + z);
      }
      dist = Math.max(hi, lo, wide);
      s += (hi - lo) * ty * 0.42; target.copy(flat).multiplyScalar(s);
    }
    return { az, tilt, dist: THREE.MathUtils.clamp(dist, 8, 70), target };
  }
  /** Distance the current view would need; lets the stage compare layouts. */
  measure() { return this.solve('white').dist; }
  private apply(p: { az: number; tilt: number; dist: number; target: THREE.Vector3 }) {
    this.ctl.target.copy(p.target);
    this.cam.position.set(Math.sin(p.az) * Math.sin(p.tilt), Math.cos(p.tilt), Math.cos(p.az) * Math.sin(p.tilt)).multiplyScalar(p.dist).add(p.target);
    this.cam.lookAt(p.target);
    this.cam.updateProjectionMatrix();
  }
  private read() {
    const d = this.cam.position.clone().sub(this.ctl.target), dist = d.length();
    return { az: Math.atan2(d.x, d.z), tilt: Math.acos(THREE.MathUtils.clamp(d.y / dist, -1, 1)), dist, target: this.ctl.target.clone() };
  }
  private async fly(to: ReturnType<CameraRig['read']>, ms: number) {
    this.anim.cancel('cam');
    const a = this.read();
    let turn = to.az - a.az; turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    if (Math.abs(Math.abs(turn) - Math.PI) < 1e-3) turn = Math.PI;
    this.flying = true; this.ctl.enabled = false;
    // half-turns rise slightly so the camera never skims the pieces
    const rise = Math.abs(turn) > 2 ? -0.18 : 0;
    await this.anim.tween(ms, (t) => {
      if (!this.flying) return;
      this.apply({ az: a.az + turn * t, tilt: Math.max(0.012, lerp(a.tilt, to.tilt, t) + rise * Math.sin(t * Math.PI)), dist: lerp(a.dist, to.dist, t), target: a.target.clone().lerp(to.target, t) });
    }, { ease: ease.inOut, tag: 'cam', fixed: true });
    this.flying = false; this.ctl.enabled = true;
  }

  go(v: View, ms = 1150) { this.view = v; this.free = false; return this.fly(this.solve(v), ms); }
  snap(v: View = this.view) { this.view = v; this.free = false; this.anim.cancel('cam'); this.flying = false; this.ctl.enabled = true; this.apply(this.solve(v)); }

  /** Auto-cam: lean toward the action, then come back to exactly where the person had the camera. */
  async lean(at: THREE.Vector3, hold = 520) {
    if (this.flying) return;
    const home = this.read(), near = { ...home, dist: home.dist * 0.84, tilt: Math.min(1.3, home.tilt + 0.09), az: home.az + (at.x > 0 ? 0.09 : -0.09), target: home.target.clone().lerp(at, 0.3) };
    const free = this.free;
    await this.fly(near, 620);
    if (this.free !== free) return;
    await this.anim.tween(hold, () => undefined, { tag: 'cam', fixed: true });
    if (this.free !== free) return;
    await this.fly(home, 900);
  }
  /** Slow low orbit around a mated king. */
  async finale(at: THREE.Vector3) {
    const home = this.read();
    const low = { az: home.az + 0.5, tilt: 1.16, dist: home.dist * 0.6, target: home.target.clone().lerp(at, 0.62).setY(0.3) };
    const free = this.free;
    await this.fly(low, 1500);
    if (this.free !== free) return;
    await this.fly({ ...low, az: low.az + 0.62, dist: low.dist * 1.04 }, 4200);
    if (this.free !== free) return;
    await this.fly(home, 1700);
  }
  settleDown() { this.anim.cancel('cam'); this.flying = false; this.ctl.enabled = true; }
  update() { if (!this.flying) return this.ctl.update(); return true; }
}
