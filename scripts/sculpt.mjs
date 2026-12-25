// Offline sculptor: signed-distance shapes -> surface nets -> simplified, quantised meshes.
import { MeshoptSimplifier as S } from 'meshoptimizer';
import { writeFileSync } from 'node:fs';
await S.ready;
const { sqrt, abs, min, max, hypot, exp, sin, cos, PI } = Math;
const smin = (a, b, k) => { const h = max(k - abs(a - b), 0) / k; return min(a, b) - h * h * k * 0.25; };
const smax = (a, b, k) => -smin(-a, -b, k);
const clamp = (x, a = 0, b = 1) => min(b, max(a, x));
const ball = (x, y, z, r) => hypot(x, y, z) - r;
const ell = (x, y, z, a, b, c) => { const k0 = hypot(x / a, y / b, z / c), k1 = hypot(x / (a * a), y / (b * b), z / (c * c)); return k1 ? (k0 * (k0 - 1)) / k1 : -min(a, b, c); };
/** Tapered limb between two points */
const limb = (x, y, z, ax, ay, az, ra, bx, by, bz, rb) => {
  const px = x - ax, py = y - ay, pz = z - az, dx = bx - ax, dy = by - ay, dz = bz - az;
  const h = clamp((px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz));
  return hypot(px - dx * h, py - dy * h, pz - dz * h) - (ra + (rb - ra) * h);
};
/** Tapered limb through a list of [x, y, r]; z is squashed by `flat` */
const chain = (x, y, z, pts, flat, k) => {
  let d = 9;
  for (let i = 0; i < pts.length - 1; i++) { const [a, b] = [pts[i], pts[i + 1]]; const e = limb(x, y, z * flat, a[0], a[1], 0, a[2], b[0], b[1], 0, b[2]); d = i ? smin(d, e, k) : e; }
  return d;
};
const NECK = [[0.0, 0.0, 0.262], [-0.045, 0.2, 0.236], [-0.085, 0.4, 0.208], [-0.075, 0.58, 0.186], [-0.02, 0.74, 0.155]];
const CREST = [[-0.045, 0.925], [-0.155, 0.85], [-0.25, 0.7], [-0.297, 0.52], [-0.3, 0.34], [-0.275, 0.17], [-0.25, 0.04]];
const crestLen = CREST.slice(1).map((p, i) => hypot(p[0] - CREST[i][0], p[1] - CREST[i][1]));

/** Horse, 0..1 tall, facing +x. `detail` 1 = carved hair and features, 0 = softened for glass. */
const horse = (detail) => (x, y, zz) => {
  const z = abs(zz);
  let d = chain(x, y, z, NECK, 1.32, 0.05);
  // chest and shoulders
  d = smin(d, ell(x - 0.115, y - 0.17, z, 0.17, 0.235, 0.165), 0.08);
  d = smin(d, ell(x + 0.02, y - 0.08, z - 0.09, 0.2, 0.2, 0.11), 0.08);
  // skull, bridge of the nose, jowl
  let h = chain(x, y, z, [[0.0, 0.765, 0.135], [0.13, 0.7, 0.121], [0.27, 0.585, 0.088], [0.375, 0.505, 0.079]], 1.22, 0.04);
  h = smin(h, ell(x - 0.065, y - 0.63, z - 0.03, 0.135, 0.15, 0.088), 0.04);
  h = smin(h, limb(x, y, z * 1.2, 0.13, 0.555, 0, 0.085, 0.335, 0.425, 0, 0.05), 0.035);
  h = smin(h, ell(x - 0.395, y - 0.487, z, 0.062, 0.07, 0.066), 0.03);
  // lips part, nostrils flare
  h = smax(h, -limb(x, y, z * 0.02, 0.285, 0.452, 0, 0.004, 0.5, 0.432, 0, 0.011), 0.012);
  h = smin(h, ell(x - 0.418, y - 0.522, z - 0.042, 0.03, 0.026, 0.02), 0.018);
  h = smax(h, -limb(x, y, z, 0.425, 0.513, 0.066, 0.0115, 0.448, 0.534, 0.054, 0.006), 0.012);
  // the line of the cheekbone
  const jc = hypot((x - 0.06) / 1.0, (y - 0.635) / 1.1, (z - 0.02) * 0.6);
  h += 0.009 * exp(-(((jc - 0.158) / 0.02) ** 2)) * clamp((z - 0.03) / 0.04) * clamp((0.24 - x) / 0.1);
  h += 0.006 * exp(-(((y - (0.63 - (x - 0.17) * 0.72)) / 0.022) ** 2)) * clamp((x - 0.15) / 0.08) * clamp((0.38 - x) / 0.09) * clamp((z - 0.03) / 0.03);
  d = smin(d, h, 0.045);
  // eye: socket, brow, lid and eyeball
  d = smax(d, -ell(x - 0.142, y - 0.725, z - 0.116, 0.044, 0.032, 0.026), 0.018);
  d = smin(d, limb(x, y, z, 0.09, 0.757, 0.094, 0.016, 0.186, 0.739, 0.088, 0.012), 0.022);
  d = smin(d, ell(x - 0.142, y - 0.722, z - 0.094, 0.027, 0.022, 0.018), 0.006);
  // ears
  let e = limb(x, y, z, -0.015, 0.83, 0.052, 0.05, 0.022, 0.935, 0.074, 0.04);
  e = smin(e, limb(x, y, z, 0.022, 0.935, 0.074, 0.04, 0.052, 1.035, 0.07, 0.007), 0.03);
  e = smax(e, -limb(x, y, z, 0.056, 0.88, 0.098, 0.02, 0.07, 0.985, 0.088, 0.008), 0.018);
  d = smin(d, e, 0.024);
  // mane: a crest with slanted locks
  let best = 9, s = 0, t = 0, side = 0;
  for (let i = 0; i < CREST.length - 1; i++) {
    const [a, b] = [CREST[i], CREST[i + 1]], dx = b[0] - a[0], dy = b[1] - a[1];
    const u = clamp(((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy));
    const q = hypot(x - a[0] - dx * u, y - a[1] - dy * u);
    if (q < best) { best = q; t = s + crestLen[i] * u; side = (x - a[0]) * dy - (y - a[1]) * dx > 0 ? 1 : -1; }
    s += crestLen[i];
  }
  const taper = clamp(t / 0.1) * 0.35 + 0.65, fade = clamp((s - t) / 0.1);
  const inward = side * best;
  let m = hypot(max(0, abs(inward + 0.008) - 0.05 * taper), max(0, z - 0.03)) - 0.042 * taper;
  const wave = sin((t - inward * 0.95 - z * 0.7 + 0.014 * sin(t * 23)) * PI * 11.5);
  m -= detail * (0.0135 * (Math.pow(wave * wave + 0.02, 0.36) - 0.62) + 0.002 * sin((t - inward * 0.95 - z * 0.7) * PI * 46)) * (0.5 + 0.5 * fade);
  d = smin(d, m, detail ? 0.016 : 0.05);
  // forelock falling between the ears
  let f = chain(x, y, z, [[-0.045, 0.918, 0.05], [0.045, 0.905, 0.043], [0.115, 0.845, 0.031], [0.168, 0.782, 0.012]], 1.0, 0.03);
  f -= detail * 0.0035 * sin(z * 150 + x * 20);
  d = smin(d, f, 0.016);
  // neck muscle
  d += detail * 0.007 * exp(-(((x + 0.105 + (y - 0.4) * 0.22) / 0.02) ** 2)) * clamp((y - 0.2) / 0.12) * clamp((0.62 - y) / 0.1) * clamp((z - 0.07) / 0.05);
  return max(d, -y - 0.02);
};

/** Bishop's mitre, 0..1 tall, with a slanted cleft */
const mitre = (x, y, z) => {
  const r = hypot(x, z);
  const p = [r, y];
  let d = chain(r, y, 0, [[0, 0.3, 0.262], [0, 0.44, 0.262], [0, 0.6, 0.18], [0, 0.76, 0.066], [0, 0.85, 0.034]], 1, 0.16);
  d = smin(d, ball(r, y - 0.912, 0, 0.082), 0.02);
  const a = 0.62, u = (x - 0.02) * cos(a) + (y - 0.45) * sin(a), v = -(x - 0.02) * sin(a) + (y - 0.45) * cos(a);
  const cut = hypot(min(u + 0.03, 0), v) - 0.026;
  d = smax(d, -cut, 0.012);
  return max(d, -y - 0.02);
};

/** Pointed ogive with an upright slot, for the marble set's bishop */
const ogive = (x, y, z) => {
  const r = hypot(x, z), R = 1.02, cx = R - 0.27;
  let d = smax(hypot(r + cx, y - 0.12) - R, -y - 0.02, 0.012);
  const cut = hypot(min(y - 0.42, 0), z) - 0.03;
  return smax(d, -max(cut, -(x - 0.0) - 0.02), 0.012);
};

function mesh(f, lo, hi, cell, target, w = 0.25) {
  const n = lo.map((l, i) => Math.ceil((hi[i] - l) / cell) + 1);
  const g = new Float32Array(n[0] * n[1] * n[2]);
  const at = (i, j, k) => i + n[0] * (j + n[1] * k);
  for (let k = 0; k < n[2]; k++) for (let j = 0; j < n[1]; j++) for (let i = 0; i < n[0]; i++) g[at(i, j, k)] = f(lo[0] + i * cell, lo[1] + j * cell, lo[2] + k * cell);
  const id = new Int32Array(g.length).fill(-1), pos = [];
  for (let k = 0; k < n[2] - 1; k++) for (let j = 0; j < n[1] - 1; j++) for (let i = 0; i < n[0] - 1; i++) {
    let c = 0, sx = 0, sy = 0, sz = 0, inside = 0;
    const v = [];
    for (let q = 0; q < 8; q++) { const w = g[at(i + (q & 1), j + ((q >> 1) & 1), k + (q >> 2))]; v.push(w); if (w < 0) inside++; }
    if (!inside || inside === 8) continue;
    for (let q = 0; q < 8; q++) for (const b of [1, 2, 4]) if (!(q & b)) {
      const w = q | b;
      if (v[q] < 0 !== v[w] < 0) { const t = v[q] / (v[q] - v[w]); sx += (q & 1) + (b === 1 ? t : 0); sy += ((q >> 1) & 1) + (b === 2 ? t : 0); sz += (q >> 2) + (b === 4 ? t : 0); c++; }
    }
    id[at(i, j, k)] = pos.length / 3;
    pos.push(lo[0] + (i + sx / c) * cell, lo[1] + (j + sy / c) * cell, lo[2] + (k + sz / c) * cell);
  }
  const idx = [];
  const quad = (a, b, c, d, flip) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; flip ? idx.push(a, c, b, a, d, c) : idx.push(a, b, c, a, c, d); };
  for (let k = 1; k < n[2] - 1; k++) for (let j = 1; j < n[1] - 1; j++) for (let i = 1; i < n[0] - 1; i++) {
    const a = g[at(i, j, k)] < 0;
    if (a !== g[at(i + 1, j, k)] < 0) quad(id[at(i, j - 1, k - 1)], id[at(i, j, k - 1)], id[at(i, j, k)], id[at(i, j - 1, k)], !a);
    if (a !== g[at(i, j + 1, k)] < 0) quad(id[at(i - 1, j, k - 1)], id[at(i - 1, j, k)], id[at(i, j, k)], id[at(i, j, k - 1)], !a);
    if (a !== g[at(i, j, k + 1)] < 0) quad(id[at(i - 1, j - 1, k)], id[at(i, j - 1, k)], id[at(i, j, k)], id[at(i - 1, j, k)], !a);
  }
  const P = Float32Array.from(pos), N = new Float32Array(P.length), e = cell * 0.35;
  for (let v = 0; v < P.length; v += 3) for (let pass = 0; pass < 3; pass++) {
    const [x, y, z] = [P[v], P[v + 1], P[v + 2]];
    let a = f(x + e, y, z) - f(x - e, y, z), b = f(x, y + e, z) - f(x, y - e, z), c = f(x, y, z + e) - f(x, y, z - e);
    const L = hypot(a, b, c) || 1; a /= L; b /= L; c /= L;
    if (pass < 2) { const s = clamp(f(x, y, z), -cell * 0.6, cell * 0.6) * 0.8; P[v] -= a * s; P[v + 1] -= b * s; P[v + 2] -= c * s; }
    else { N[v] = a; N[v + 1] = b; N[v + 2] = c; }
  }
  const [si, err] = S.simplifyWithAttributes(Uint32Array.from(idx), P, 3, N, 3, [w, w, w], null, target * 3, 0.02);
  const [remap, count] = S.compactMesh(si);
  const op = new Float32Array(count * 3), on = new Float32Array(count * 3);
  for (let v = 0; v < P.length / 3; v++) if (remap[v] !== 0xffffffff) for (let q = 0; q < 3; q++) { op[remap[v] * 3 + q] = P[v * 3 + q]; on[remap[v] * 3 + q] = N[v * 3 + q]; }
  console.log('verts', count, 'tris', si.length / 3, 'from', idx.length / 3, 'err', err.toFixed(5));
  const p16 = Int16Array.from(op, (q) => Math.round(q * 20000)), n8 = Int8Array.from(on, (q) => Math.round(q * 127)), i16 = Uint16Array.from(si);
  const b64 = (t) => Buffer.from(t.buffer, t.byteOffset, t.byteLength).toString('base64');
  return { p: b64(p16), n: b64(n8), i: b64(i16) };
}
const c = Number(process.argv[2] ?? 0.0072);
const out = {
  knight: mesh(horse(1), [-0.42, -0.04, -0.32], [0.54, 1.08, 0.32], c, 16000),
  knightSoft: mesh(horse(0), [-0.42, -0.04, -0.32], [0.54, 1.08, 0.32], c, 9000),
  ogive: mesh(ogive, [-0.34, -0.04, -0.34], [0.34, 0.9, 0.34], 0.0065, 3200, 0.9),
  mitre: mesh(mitre, [-0.34, -0.04, -0.34], [0.34, 1.04, 0.34], 0.0065, 7000, 0.9),
};
writeFileSync('src/data/sculpted.json', JSON.stringify(out));
