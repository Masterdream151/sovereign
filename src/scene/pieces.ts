import * as THREE from 'three';
import sculpted from '../data/sculpted.json';
import type { PieceType } from '../rules/types';
import { Profile, bead, join, ring, turn, wrapUV } from './geometry';

export type PieceStyle = 'staunton' | 'architect' | 'gilded';
export interface PieceShape { body: THREE.BufferGeometry; trim: THREE.BufferGeometry | null; height: number; radius: number }

const bytes = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)).buffer;
function carved(name: keyof typeof sculpted): THREE.BufferGeometry {
  const m = sculpted[name], g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(new Int16Array(bytes(m.p)), (v) => v / 20000), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(Float32Array.from(new Int8Array(bytes(m.n)), (v) => v / 127), 3));
  g.setIndex(new THREE.BufferAttribute(new Uint16Array(bytes(m.i)), 1));
  return wrapUV(g);
}
const put = (g: THREE.BufferGeometry, s: number, y: number, x = 0) => g.clone().applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, 0), new THREE.Quaternion(), new THREE.Vector3(s, s, s)));

/** Rounded merlons around a tower top */
function merlons(count: number, r0: number, r1: number, y: number, h: number, gap: number, ease = 0.008): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + gap / 2, b = ((i + 1) / count) * Math.PI * 2 - gap / 2;
    const s = new THREE.Shape();
    s.absarc(0, 0, r1 - ease, a, b, false);
    s.absarc(0, 0, r0 + ease, b, a, true);
    const g = new THREE.ExtrudeGeometry(s, { depth: h - ease * 2, bevelSize: ease, bevelThickness: ease, bevelSegments: 2, curveSegments: 8 });
    g.rotateX(-Math.PI / 2); g.translate(0, y + ease, 0);
    parts.push(wrapUV(g));
  }
  return join(...parts);
}

function cross(size: number, y: number, depth: number, flare: number): THREE.BufferGeometry {
  const s = new THREE.Shape(), a = size * 0.13, b = size * 0.5, f = flare;
  // cross pattée, drawn clockwise from the foot
  const arm = (dx: number, dy: number, px: number, py: number) => {
    const P = (u: number, v: number): Pt2 => [dx * u + px * v, dy * u + py * v];
    s.lineTo(...P(a, -a)); s.quadraticCurveTo(...P(b * 0.7, -a), ...P(b, -a * f)); s.lineTo(...P(b, a * f)); s.quadraticCurveTo(...P(b * 0.7, a), ...P(a, a));
  };
  type Pt2 = [number, number];
  s.moveTo(-a, -a); arm(0, -1, 1, 0); arm(1, 0, 0, 1); arm(0, 1, -1, 0); arm(-1, 0, 0, -1);
  const g = new THREE.ExtrudeGeometry(s, { depth: depth * 0.5, bevelSize: size * 0.045, bevelThickness: depth * 0.25, bevelSegments: 3, curveSegments: 6 });
  g.translate(0, y + size * 0.54, -depth * 0.25); g.rotateY(Math.PI / 2);
  return wrapUV(g);
}

/** Moulded Staunton foot; ends at radius `neck`, height `h`. */
const foot = (R: number, h: number, neck: number) =>
  new Profile(0, 0).to(R * 0.93, 0).to(R, 0.018).to(R, 0.05).bead(R * 0.95, 0.1, 0.012).to(R * 0.9, 0.106).to(R * 0.88, 0.128)
    .sweep(R * 0.86, 0.128 + (h - 0.128) * 0.32, neck + (R - neck) * 0.34, 0.128 + (h - 0.128) * 0.52)
    .sweep(neck + 0.012, 0.128 + (h - 0.128) * 0.7, neck, h, 8);
/** Doubled collar beneath a head */
const collar = (p: Profile, r: number, y: number, w: number) =>
  p.to(r, y).sweep(r + w * 0.6, y + 0.006, r + w, y + 0.026, 6).bead(r + w * 0.92, y + 0.052, 0.008, 5).to(r + w * 0.35, y + 0.064).to(r + w * 0.3, y + 0.078).bead(r + w * 0.3, y + 0.108, 0.018, 6);

function staunton(t: PieceType, S: number, gilded: boolean): { body: THREE.BufferGeometry[]; trim: THREE.BufferGeometry[]; h: number; r: number } {
  const trim: THREE.BufferGeometry[] = [];
  const gild = (r: number, y: number, k = 0.011) => { if (gilded) trim.push(ring(r, y, k, k * 1.1, S)); };
  switch (t) {
    case 'p': {
      const p = foot(0.265, 0.27, 0.112).sweep(0.085, 0.36, 0.078, 0.5).to(0.08, 0.505).sweep(0.12, 0.51, 0.158, 0.53, 6).bead(0.15, 0.556, 0.008, 5).to(0.09, 0.572).dome(0.695, 0.148);
      gild(0.262, 0.075, 0.012); gild(0.155, 0.543);
      return { body: [turn(p, S)], trim, h: 0.845, r: 0.265 };
    }
    case 'r': {
      const p = foot(0.31, 0.3, 0.185).sweep(0.158, 0.44, 0.152, 0.6).to(0.155, 0.61).sweep(0.17, 0.655, 0.222, 0.665, 6).bead(0.222, 0.692, 0.008, 5).to(0.215, 0.7).to(0.224, 0.72).to(0.238, 0.85).to(0.166, 0.85).to(0.166, 0.79).to(0, 0.785);
      gild(0.307, 0.075, 0.012); gild(0.23, 0.68, 0.012);
      return { body: [turn(p, S), merlons(6, 0.164, 0.24, 0.848, 0.105, 0.24)], trim, h: 0.955, r: 0.31 };
    }
    case 'n': {
      const p = foot(0.315, 0.2, 0.262).to(0.262, 0.205).bead(0.255, 0.24, 0.012, 6).to(0, 0.245);
      gild(0.312, 0.075, 0.012); gild(0.266, 0.222);
      return { body: [turn(p, S), put(carved(gilded ? 'knightSoft' : 'knight'), 0.93, 0.232, 0.015)], trim, h: 1.19, r: 0.315 };
    }
    case 'b': {
      const p = collar(foot(0.3, 0.33, 0.118).sweep(0.088, 0.46, 0.08, 0.64), 0.08, 0.645, 0.09).to(0.1, 0.762).to(0, 0.765);
      gild(0.297, 0.075, 0.012); gild(0.166, 0.68);
      if (gilded) trim.push(bead(0.047, 1.243));
      return { body: [turn(p, S), put(carved('mitre'), 0.535, 0.752)], trim, h: 1.28, r: 0.3 };
    }
    case 'q': {
      const p = collar(foot(0.335, 0.38, 0.128).sweep(0.098, 0.58, 0.088, 0.86), 0.088, 0.87, 0.105)
        .to(0.108, 0.985).sweep(0.118, 1.12, 0.196, 1.29, 12).to(0.208, 1.31).to(0.2, 1.335).to(0.172, 1.325).to(0.158, 1.29).sweep(0.13, 1.345, 0.05, 1.365, 8).to(0.03, 1.372).dome(1.416, 0.05, 0, 12);
      const crown = (a: number, r: number, y: number): [number, number] => {
        const k = THREE.MathUtils.smoothstep(y, 1.2, 1.335) * THREE.MathUtils.smoothstep(r, 0.15, 0.19);
        const w = Math.pow(0.5 - 0.5 * Math.cos(a * 9), 1.6);
        return [r + k * 0.012 * (1 - w), y - k * w * 0.05];
      };
      gild(0.332, 0.075, 0.012); gild(0.19, 0.906); 
      if (gilded) trim.push(bead(0.054, 1.418));
      return { body: [turn(p.eased(), Math.max(108, S * 2), crown)], trim, h: 1.47, r: 0.335 };
    }
    default: {
      const p = collar(foot(0.345, 0.41, 0.14).sweep(0.108, 0.64, 0.096, 0.98), 0.096, 0.99, 0.112)
        .to(0.116, 1.105).sweep(0.124, 1.24, 0.196, 1.4, 12).bead(0.19, 1.428, 0.012, 6).to(0.176, 1.434).sweep(0.15, 1.5, 0.05, 1.515, 9).to(0.03, 1.522).to(0, 1.524);
      gild(0.342, 0.075, 0.012); gild(0.206, 1.026); gild(0.2, 1.414);
      const c = cross(0.21, 1.49, 0.062, 1.7);
      if (gilded) trim.push(c);
      return { body: gilded ? [turn(p, S)] : [turn(p, S), c], trim, h: 1.71, r: 0.345 };
    }
  }
}

/** Stepped, chamfered forms for the marble set, each banded in champagne brass. */
function architect(t: PieceType, S: number) {
  const trim: THREE.BufferGeometry[] = [];
  const base = (R: number) => {
    trim.push(turn(new Profile(R * 0.8, 0.098).to(R * 0.86, 0.098).to(R * 0.86, 0.126).to(R * 0.8, 0.126).eased(0.004), S));
    return new Profile(0, 0).to(R - 0.012, 0).to(R, 0.012).to(R, 0.074).to(R - 0.03, 0.1).to(R * 0.8, 0.1).to(R * 0.8, 0.124).to(R * 0.86, 0.124).to(R * 0.86, 0.15).to(R * 0.8, 0.166);
  };
  const band = (r: number, y: number, h = 0.026) => trim.push(turn(new Profile(r - 0.03, y).to(r, y).to(r, y + h).to(r - 0.03, y + h).eased(0.004), S));
  switch (t) {
    case 'p': {
      const p = base(0.265).to(0.155, 0.166).to(0.078, 0.5).to(0.14, 0.525).to(0.14, 0.532).to(0.06, 0.558).dome(0.69, 0.142);
      band(0.143, 0.53);
      return { body: [turn(p, S)], trim, h: 0.832, r: 0.265 };
    }
    case 'r': {
      const p = base(0.31).to(0.215, 0.166).to(0.182, 0.61).to(0.232, 0.665).to(0.232, 0.8).to(0.15, 0.8).to(0.15, 0.75).to(0, 0.75);
      band(0.236, 0.665);
      return { body: [turn(p, S), merlons(4, 0.15, 0.232, 0.798, 0.135, 0.42, 0.01)], trim, h: 0.933, r: 0.31 };
    }
    case 'n': {
      const p = base(0.315).to(0.24, 0.166).to(0.236, 0.21).to(0, 0.215);
      // planar horse: a chamfered slab with an inset cheek
      const o: [number, number][] = [[-0.225, 0], [-0.265, 0.24], [-0.235, 0.5], [-0.12, 0.74], [-0.015, 0.83], [0.01, 0.955], [0.075, 0.825], [0.16, 0.72], [0.36, 0.5], [0.375, 0.415], [0.315, 0.35], [0.225, 0.375], [0.1, 0.42], [0.205, 0.22], [0.215, 0]];
      const s = new THREE.Shape(o.map(([x, y]) => new THREE.Vector2(x * 0.93, y)));
      const slab = new THREE.ExtrudeGeometry(s, { depth: 0.15, bevelSize: 0.03, bevelThickness: 0.045, bevelOffset: -0.03, bevelSegments: 1 });
      slab.translate(0, 0.205, -0.075);
      const c = new THREE.Shape([[-0.075, 0.6], [0.02, 0.735], [0.13, 0.665], [0.17, 0.56], [0.07, 0.455], [-0.05, 0.48]].map(([x, y]) => new THREE.Vector2(x, y)));
      const cheek = new THREE.ExtrudeGeometry(c, { depth: 0.255, bevelSize: 0.022, bevelThickness: 0.022, bevelOffset: -0.022, bevelSegments: 1 });
      cheek.translate(0, 0.205, -0.1275);
      for (const z of [0.143, -0.143]) { const e = bead(0.02, 0, 16); e.translate(0.055, 0.86, z); trim.push(e); }
      band(0.243, 0.19, 0.022);
      return { body: [turn(p, S), wrapUV(slab), wrapUV(cheek)], trim, h: 1.16, r: 0.315 };
    }
    case 'b': {
      const p = base(0.3).to(0.195, 0.166).to(0.09, 0.62).to(0.155, 0.655).to(0.155, 0.67).to(0, 0.69);
      band(0.158, 0.655);
      trim.push(bead(0.036, 1.26));
      return { body: [turn(p, S), put(carved('ogive'), 0.6, 0.682)], trim, h: 1.296, r: 0.3 };
    }
    case 'q': {
      const p = base(0.335).to(0.225, 0.166).to(0.094, 0.92).to(0.165, 0.96).to(0.165, 0.985).to(0.104, 1.01).to(0.205, 1.29).to(0.205, 1.32).to(0.175, 1.335).to(0.15, 1.31).to(0, 1.355);
      band(0.169, 0.96); band(0.209, 1.292, 0.03);
      trim.push(bead(0.058, 1.4));
      for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2, b = bead(0.019, 1.345, 12); b.translate(Math.cos(a) * 0.186, 0, Math.sin(a) * 0.186); trim.push(b); }
      return { body: [turn(p, S)], trim, h: 1.458, r: 0.335 };
    }
    default: {
      const p = base(0.345).to(0.235, 0.166).to(0.1, 1.03).to(0.172, 1.07).to(0.172, 1.095).to(0.11, 1.12).to(0.2, 1.39).to(0.2, 1.42).to(0.12, 1.49).to(0, 1.495);
      band(0.176, 1.07); band(0.204, 1.392, 0.03);
      trim.push(cross(0.22, 1.475, 0.06, 1.0));
      return { body: [turn(p, S)], trim, h: 1.7, r: 0.345 };
    }
  }
}

/** Crown emblem laid flat on a king's upper disc */
function emblem(y: number, size: number): THREE.BufferGeometry {
  const s = new THREE.Shape(([[-0.5, -0.32], [-0.6, 0.3], [-0.28, 0.02], [0, 0.44], [0.28, 0.02], [0.6, 0.3], [0.5, -0.32]] as [number, number][]).map(([x, z]) => new THREE.Vector2(x * size, z * size)));
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.008, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 2 });
  const parts = [g];
  for (const [x, z] of [[-0.6, 0.36], [0, 0.51], [0.6, 0.36]]) { const b = new THREE.SphereGeometry(size * 0.085, 12, 8); b.translate(x * size, z * size, 0.008); parts.push(b as any); }
  const m = join(...parts.map(wrapUV));
  m.rotateX(-Math.PI / 2); m.translate(0, y, 0);
  return m;
}

export const DISC = { h: 0.175, r: 0.4 };
function disc(style: PieceStyle, S: number, crown: boolean): PieceShape {
  const { h, r } = DISC;
  const trim: THREE.BufferGeometry[] = [];
  let p: Profile;
  if (style === 'architect') {
    p = new Profile(0, 0.012).to(r - 0.07, 0.012).to(r - 0.06, 0).to(r - 0.025, 0).to(r, 0.025).to(r, h - 0.04).to(r - 0.03, h - 0.004).to(r - 0.085, h - 0.004).to(r - 0.085, h - 0.02).to(r - 0.13, h - 0.02).to(r - 0.13, h - 0.006).to(r - 0.2, h - 0.022).to(0, h - 0.022);
    trim.push(turn(new Profile(r - 0.128, h - 0.03).to(r - 0.128, h - 0.006).to(r - 0.087, h - 0.006).to(r - 0.087, h - 0.03).pts.reverse(), S));
  } else if (style === 'gilded') {
    p = new Profile(0, 0.01).to(r - 0.08, 0.01).to(r - 0.07, 0).to(r - 0.04, 0).sweep(r, 0.004, r, h * 0.36, 7).to(r, h * 0.64).sweep(r, h, r - 0.05, h, 7).to(r - 0.09, h).sweep(r - 0.12, h - 0.032, 0, h - 0.036, 9);
    trim.push(ring(r - 0.004, h * 0.5, 0.012, 0.016, S), ring(r - 0.085, h - 0.004, 0.008, 0.007, S));
  } else {
    p = new Profile(0, 0.012).to(r - 0.09, 0.012).to(r - 0.08, 0).to(r - 0.03, 0).to(r - 0.004, 0.022).to(r, 0.03).to(r, h - 0.03).to(r - 0.004, h - 0.022).to(r - 0.03, h).to(r - 0.07, h);
    for (let i = 0; i < 3; i++) { const q = r - 0.085 - i * 0.05; p.to(q, h - 0.016).to(q - 0.018, h - 0.016).to(q - 0.028, h - 0.003); }
    p.to(r - 0.235, h - 0.02).sweep(r - 0.3, h - 0.004, 0, h - 0.004, 6);
  }
  // reeded edge on the timber discs
  const reed = style === 'staunton' ? (a: number, q: number, y: number): [number, number] => [q > r - 0.003 && y > 0.025 && y < h - 0.025 ? q - 0.008 * Math.pow(0.5 - 0.5 * Math.cos(a * 48), 2) : q, y] : undefined;
  if (crown) trim.push(emblem(h - (style === 'gilded' ? 0.034 : style === 'architect' ? 0.02 : 0.004), 0.17));
  return { body: turn(p, reed ? 192 : Math.max(64, S), reed), trim: trim.length ? join(...trim) : null, height: h, radius: r };
}

export type ShapeKey = PieceType | 'crown';
const store = new Map<string, PieceShape>();
export function shape(style: PieceStyle, key: ShapeKey, segs: number): PieceShape {
  const id = style + key + segs;
  let s = store.get(id);
  if (s) return s;
  if (key === 'man' || key === 'king' || key === 'crown') s = disc(style, segs, key === 'crown');
  else {
    const q = style === 'architect' ? architect(key, segs) : staunton(key, segs, style === 'gilded');
    s = { body: join(...q.body), trim: q.trim.length ? join(...q.trim) : null, height: q.h, radius: q.r };
  }
  store.set(id, s);
  return s;
}
