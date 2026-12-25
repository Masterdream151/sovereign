import * as THREE from 'three';
import type { Sq } from '../rules/types';
import type { Animator } from './anim';
import type { BoardModel } from './board';

export type MarkKind = 'select' | 'move' | 'take' | 'last' | 'check' | 'hint' | 'focus' | 'must';
const KIND: Record<MarkKind, { shape: number; color: [number, number, number]; alpha: number; y: number }> = {
  // colours above 1 feed the bloom pass
  select: { shape: 0, color: [2.1, 1.22, 0.36], alpha: 1, y: 0.0062 },
  move: { shape: 1, color: [1.75, 1.05, 0.34], alpha: 0.92, y: 0.006 },
  take: { shape: 2, color: [2.3, 0.7, 0.22], alpha: 0.95, y: 0.006 },
  last: { shape: 3, color: [1.0, 0.5, 0.1], alpha: 0.5, y: 0.004 },
  check: { shape: 4, color: [3.2, 0.32, 0.16], alpha: 0.95, y: 0.005 },
  hint: { shape: 0, color: [0.55, 1.7, 1.9], alpha: 0.95, y: 0.0064 },
  focus: { shape: 5, color: [1.5, 1.35, 1.1], alpha: 0.9, y: 0.0066 },
  must: { shape: 3, color: [1.5, 0.78, 0.18], alpha: 0.5, y: 0.0045 },
};

/** Flat light on the squares: selection ring, destinations, last move, check. */
export class Markers {
  readonly group = new THREE.Group();
  private geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  private live = new Map<string, THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>>();
  private beams: THREE.Mesh[] = [];
  constructor(private anim: Animator, public board: BoardModel) {}

  private make(kind: MarkKind) {
    const k = KIND[kind];
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { c: { value: new THREE.Vector3(...k.color) }, a: { value: 0 }, s: { value: k.shape }, g: { value: 0.7 } },
      vertexShader: 'varying vec2 v; void main(){ v=uv*2.-1.; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `varying vec2 v; uniform vec3 c; uniform float a,g; uniform int s;
        float band(float d,float w){ float e=fwidth(d); return 1.-smoothstep(w-e,w+e,abs(d)); }
        void main(){ float r=length(v), q=max(abs(v.x),abs(v.y)), m=0.;
          float d=0.; // a dark keyline keeps gold readable on pale stone
          if(s==0){ m=band(r-.86,.034); d=band(r-.86,.075); }
          else if(s==1){ float e=fwidth(r); m=1.-smoothstep(.165-e,.165+e,r); d=1.-smoothstep(.215-e,.215+e,r); }
          else if(s==2){ m=band(r-.88,.045); d=band(r-.88,.085); }
          else if(s==3) m=(smoothstep(.55,.99,q)*.75+.25)*step(q,.985);
          else if(s==4) m=exp(-r*r*2.1)*.9+band(r-.9,.03);
          else { vec2 p=abs(v); float cnr=step(.62,p.x)*step(.62,p.y); m=band(q-.93,.03)*cnr; d=band(q-.93,.06)*step(.58,p.x)*step(.58,p.y); }
          m=clamp(m,0.,1.); d*=.55*(1.-m); float o=m+d;
          gl_FragColor=vec4((c*g*m+vec3(.03,.014,.004)*d)/max(o,1e-4),o*a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const m = new THREE.Mesh(this.geo, mat);
    m.renderOrder = 3; m.scale.setScalar(this.board.cell * 0.97); m.position.y = k.y;
    return m;
  }
  /** Boost used when bloom is off, so rings still read. */
  gain = 0.7;

  set(list: { sq: Sq; kind: MarkKind }[]) {
    const want = new Map(list.map((m) => [`${m.kind}:${m.sq.f},${m.sq.r}`, m]));
    for (const [k, mesh] of this.live) if (!want.has(k)) {
      this.live.delete(k);
      const from = mesh.material.uniforms.a.value;
      this.anim.tween(140, (t) => (mesh.material.uniforms.a.value = from * (1 - t)), { fixed: true }).then(() => { this.group.remove(mesh); mesh.material.dispose(); });
    }
    let i = 0;
    for (const [k, m] of want) {
      if (this.live.has(k)) continue;
      const mesh = this.make(m.kind), p = this.board.pos(m.sq), full = this.board.cell * 0.97, alpha = KIND[m.kind].alpha;
      mesh.position.x = p.x; mesh.position.z = p.z; mesh.material.uniforms.g.value = this.gain;
      this.group.add(mesh); this.live.set(k, mesh);
      const grow = m.kind === 'move' || m.kind === 'take';
      this.anim.tween(220, (t) => { mesh.material.uniforms.a.value = alpha * t; mesh.scale.setScalar(full * (grow ? 0.6 + 0.4 * t : 1.12 - 0.12 * t)); }, { delay: grow ? Math.min(160, i++ * 9) : 0, fixed: true });
    }
  }

  /** Threads of light from an attacker to what it attacks. */
  beam(from: Sq, to: Sq[], tone: 'gold' | 'red' = 'gold') {
    this.clearBeams();
    const color = tone === 'gold' ? new THREE.Color(2.4, 1.6, 0.6) : new THREE.Color(2.6, 0.5, 0.25);
    for (const t of to) {
      const a = this.board.pos(from, 0.5), b = this.board.pos(t, 0.5), d = a.distanceTo(b);
      if (d < 0.1) continue;
      const mid = a.clone().lerp(b, 0.5).setY(0.75 + d * 0.16);
      const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
      const m = new THREE.Mesh(new THREE.TubeGeometry(curve, 40, 0.017, 6), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false }));
      m.renderOrder = 4; this.group.add(m); this.beams.push(m);
      const count = m.geometry.index!.count, mat = m.material as THREE.MeshBasicMaterial;
      this.anim.tween(2600, (k) => { m.geometry.setDrawRange(0, Math.floor((count * Math.min(1, k * 5)) / 36) * 36); mat.opacity = Math.min(1, (1 - k) * 3) * 0.9; }, { fixed: true, tag: 'beam' })
        .then(() => { this.group.remove(m); m.geometry.dispose(); mat.dispose(); });
    }
  }
  clearBeams() { this.anim.cancel('beam'); this.beams = []; }
  reset() { for (const m of this.live.values()) { this.group.remove(m); m.material.dispose(); } this.live.clear(); this.clearBeams(); }
}
