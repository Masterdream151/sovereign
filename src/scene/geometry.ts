import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

type Pt = [number, number];

/** A turning profile: radius and height, drawn from the foot upward. */
export class Profile {
  pts: Pt[] = [];
  constructor(r = 0, y = 0) { this.pts.push([r, y]); }
  private get end() { return this.pts[this.pts.length - 1]; }
  to(r: number, y: number) { this.pts.push([r, y]); return this; }
  by(r: number, y: number) { const [a, b] = this.end; return this.to(a + r, b + y); }
  /** quadratic sweep */
  sweep(cr: number, cy: number, r: number, y: number, n = 10) {
    const [a, b] = this.end;
    for (let i = 1; i <= n; i++) { const t = i / n, u = 1 - t; this.to(u * u * a + 2 * u * t * cr + t * t * r, u * u * b + 2 * u * t * cy + t * t * y); }
    return this;
  }
  /** a rounded bead bulging outward from the current point up to (r, y) */
  bead(r: number, y: number, out: number, n = 8) {
    const [a, b] = this.end;
    for (let i = 1; i <= n; i++) { const t = i / n; this.to(a + (r - a) * t + Math.sin(t * Math.PI) * out, b + (y - b) * (0.5 - 0.5 * Math.cos(t * Math.PI))); }
    return this;
  }
  /** sphere of radius R centred at height c, entered at the current radius and closed at the axis (or at `stop` radians from the top) */
  dome(c: number, R: number, stop = 0, n = 18) {
    const [a, b] = this.end;
    const from = Math.acos(THREE.MathUtils.clamp((b - c) / R, -1, 1));
    for (let i = 0; i <= n; i++) { const t = from + (stop - from) * (i / n); this.to(Math.max(0, R * Math.sin(t)), c + R * Math.cos(t)); }
    void a;
    return this;
  }
  /** Rounds every hard corner so turned edges catch the light. */
  eased(rad = 0.007): Pt[] {
    const p = this.pts.filter((q, i, l) => !i || Math.hypot(q[0] - l[i - 1][0], q[1] - l[i - 1][1]) > 1e-5);
    const out: Pt[] = [p[0]];
    for (let i = 1; i < p.length - 1; i++) {
      const [a, b, c] = [p[i - 1], p[i], p[i + 1]];
      const la = Math.hypot(a[0] - b[0], a[1] - b[1]), lc = Math.hypot(c[0] - b[0], c[1] - b[1]);
      const dot = ((b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1])) / (la * lc);
      if (dot > 0.9) { out.push(b); continue; }
      const e = Math.min(rad, la * 0.45, lc * 0.45);
      const s: Pt = [b[0] + ((a[0] - b[0]) * e) / la, b[1] + ((a[1] - b[1]) * e) / la];
      const t: Pt = [b[0] + ((c[0] - b[0]) * e) / lc, b[1] + ((c[1] - b[1]) * e) / lc];
      out.push(s, [(s[0] + t[0] + 2 * b[0]) / 4, (s[1] + t[1] + 2 * b[1]) / 4], t);
    }
    out.push(p[p.length - 1]);
    return out;
  }
}

/** Solid of revolution with arc-length UVs, mirrored around the back so timber shows no seam. */
export function turn(profile: Profile | Pt[], segs = 56, warp?: (a: number, r: number, y: number) => Pt): THREE.BufferGeometry {
  const p = Array.isArray(profile) ? profile : profile.eased();
  const n = p.length, pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
  const nr: Pt[] = p.map((_, i) => {
    const a = p[Math.max(0, i - 1)], b = p[Math.min(n - 1, i + 1)];
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
    return [dy / l, -dx / l];
  });
  let len = 0; const arc = p.map((q, i) => (len += i ? Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) : 0));
  for (let s = 0; s <= segs; s++) {
    const a = (s / segs) * Math.PI * 2, c = Math.cos(a), t = Math.sin(a);
    for (let i = 0; i < n; i++) {
      const [r, y] = warp ? warp(a, p[i][0], p[i][1]) : p[i];
      pos.push(c * r, y, t * r); nor.push(c * nr[i][0], nr[i][1], t * nr[i][0]);
      uv.push(1 - Math.abs((s / segs) * 2 - 1), arc[i]);
    }
  }
  for (let s = 0; s < segs; s++) for (let i = 0; i < n - 1; i++) {
    const a = s * n + i, b = a + n;
    idx.push(a, a + 1, b, b, a + 1, b + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  if (warp) g.computeVertexNormals();
  return g;
}

/** Cylindrical UVs for carved and extruded parts, matching `turn`. */
export function wrapUV(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const p = g.getAttribute('position'), uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    uv[i * 2] = Math.abs(Math.atan2(p.getZ(i), p.getX(i)) / Math.PI);
    uv[i * 2 + 1] = p.getY(i) + p.getX(i) * 0.15;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (!g.index) g.setIndex(Array.from({ length: p.count }, (_, i) => i));
  return g;
}

export const join = (...g: THREE.BufferGeometry[]): THREE.BufferGeometry => {
  for (const x of g) for (const k of Object.keys(x.attributes)) if (!['position', 'normal', 'uv'].includes(k)) x.deleteAttribute(k);
  return g.length === 1 ? g[0] : mergeGeometries(g.map((x) => (x.index ? x : wrapUV(x))))!;
};

export const ring = (r: number, y: number, thick: number, tall = thick, segs = 56) =>
  turn(new Profile(r - thick, y - tall).to(r + thick * 0.6, y - tall).to(r + thick, y - tall * 0.4).to(r + thick, y + tall * 0.4).to(r + thick * 0.6, y + tall).to(r - thick, y + tall).eased(thick * 0.5), segs);
export const bead = (r: number, y: number, segs = 24) => turn(new Profile(0, y - r).dome(y, r, 0, 14).pts, segs);

/** Box with softened edges on every side, for boards, trays and plinths. `rings` are [outset, y] pairs from top to bottom. */
export function moulding(halfX: number, halfZ: number, corner: number, rings: Pt[], capTop = true, arc = 5): THREE.BufferGeometry {
  const loop = (o: number) => {
    const out: { x: number; z: number; nx: number; nz: number; s: number }[] = [];
    const c = Math.max(0.001, corner + o), hx = halfX + o - c, hz = halfZ + o - c;
    let s = 0;
    for (const [sx, sz, a0] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]] as const)
      for (let i = 0; i <= arc; i++) {
        const a = (a0 + i / arc) * Math.PI * 0.5, nx = Math.cos(a), nz = Math.sin(a);
        out.push({ x: sx * hx + nx * c, z: sz * hz + nz * c, nx, nz, s });
      }
    out.push({ ...out[0] });
    for (let i = 1; i < out.length; i++) { s += Math.hypot(out[i].x - out[i - 1].x, out[i].z - out[i - 1].z); out[i].s = s; }
    return out;
  };
  const pos: number[] = [], uv: number[] = [], idx: number[] = [], nor: number[] = [];
  const m = (arc + 1) * 4 + 1;
  let run = 0;
  rings.forEach(([o, y], k) => {
    if (k) run += Math.hypot(o - rings[k - 1][0], y - rings[k - 1][1]);
    const a = rings[Math.max(0, k - 1)], b = rings[Math.min(rings.length - 1, k + 1)];
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
    for (const p of loop(o)) { pos.push(p.x, y, p.z); nor.push((p.nx * -dy) / l, dx / l, (p.nz * -dy) / l); uv.push(run * 0.3, p.s * 0.12); }
  });
  for (let k = 0; k < rings.length - 1; k++) for (let i = 0; i < m - 1; i++) {
    const a = k * m + i, b = a + m;
    idx.push(a, a + 1, b, b, a + 1, b + 1);
  }
  if (capTop) {
    const base = pos.length / 3, [o, y] = rings[0], l = loop(o);
    pos.push(0, y, 0); nor.push(0, 1, 0); uv.push(0, 0);
    for (const p of l) { pos.push(p.x, y, p.z); nor.push(0, 1, 0); uv.push(p.x * 0.12, p.z * 0.12); }
    for (let i = 1; i < m; i++) idx.push(base, base + i + 1, base + i);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}
